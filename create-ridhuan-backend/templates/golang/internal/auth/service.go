package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"github.com/RidhuanDEV/golang-backend/internal/timeutil"
	"strings"
	"sync"
	"time"

	"database/sql"
	// @feature:audit:start
	"github.com/RidhuanDEV/golang-backend/internal/audit"
	// @feature:audit:end
	"github.com/RidhuanDEV/golang-backend/internal/db"
	"github.com/RidhuanDEV/golang-backend/internal/db/projection"
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	"github.com/RidhuanDEV/golang-backend/internal/fault"
	"github.com/RidhuanDEV/golang-backend/internal/model"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

const accessTokenTTL = 15 * time.Minute

// Unknown emails still pay one bcrypt comparison so response time does not reveal which accounts exist.
var dummyPasswordHash = sync.OnceValue(func() []byte {
	secret := make([]byte, 16)
	_, _ = rand.Read(secret)
	hash, _ := bcrypt.GenerateFromPassword(secret, 12)
	return hash
})

type Actor = model.Actor
type Claims struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	// @feature:rbac:start
	RoleID string `json:"roleId"`
	// @feature:rbac:end
	TokenUse string `json:"tokenUse"`
	jwt.RegisteredClaims
}
type Service struct {
	Pool    db.Connection
	Queries sqlc.Querier
	// @feature:audit:start
	Audit *audit.Writer
	// @feature:audit:end
	Secret           []byte
	Issuer, Audience string
	// RefreshAbsolute is fixed on the family at login; RefreshIdle bounds each rotated token.
	RefreshIdle, RefreshAbsolute time.Duration
}

// idleExpiry keeps a token within the idle window but never past its family's absolute expiry.
func (s *Service) idleExpiry(now, family time.Time) time.Time {
	if idle := now.Add(s.RefreshIdle); idle.Before(family) {
		return idle
	}
	return family
}

func (s *Service) Register(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	b model.Credentials,
) (model.AuthUser, error) {
	if err := fault.Email(b.Email); err != nil {
		return model.AuthUser{}, err
	}
	if len(b.Password) < 6 || len(b.Password) > 72 {
		return model.AuthUser{}, fault.New(fault.Invalid, "Password must contain 6-72 bytes")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(b.Password), 12)
	if err != nil {
		return model.AuthUser{}, fault.DB(err)
	}
	run := func(q sqlc.Querier) (model.AuthUser, error) {
		params := sqlc.CreateUserParams{Lower: b.Email, Password: string(hash)}
		// @feature:rbac:start
		r, err := q.FindRoleByName(ctx, "user")
		if err != nil {
			return model.AuthUser{}, fault.DB(err)
		}
		params.RoleID = r.ID
		// @feature:rbac:end
		row, err := q.CreateUser(ctx, params)
		if err != nil {
			return model.AuthUser{}, fault.DB(err)
		}
		return projection.AuthUser(row), nil
	}
	// @feature:audit:start
	if s.Audit != nil {
		return audit.Mutate(ctx, s.Audit, p, nil, "CREATE", func(q sqlc.Querier) (model.AuthUser, audit.Change, error) {
			out, err := run(q)
			if err != nil {
				return model.AuthUser{}, audit.Change{}, err
			}
			change, err := audit.Capture(out.ID, (*model.AuthUser)(nil), &out)
			return out, change, err
		})
	}
	// @feature:audit:end
	var out model.AuthUser
	if err = s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		var txErr error
		out, txErr = run(q)
		return txErr
	}); err != nil {
		return model.AuthUser{}, fault.DB(err)
	}
	return out, nil
}
func (s *Service) Login(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	b model.Credentials,
) (model.TokenPair, error) {
	row, err := s.Queries.FindActiveUserByEmail(ctx, strings.ToLower(b.Email))
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			return model.TokenPair{}, fault.DB(err)
		}
		_ = bcrypt.CompareHashAndPassword(dummyPasswordHash(), []byte(b.Password))
		return model.TokenPair{}, fault.New(fault.Unauthorized, "Invalid credentials")
	}
	if bcrypt.CompareHashAndPassword([]byte(row.Password), []byte(b.Password)) != nil {
		return model.TokenPair{}, fault.New(fault.Unauthorized, "Invalid credentials")
	}
	roleID := ""
	// @feature:rbac:start
	roleID = row.RoleID
	// @feature:rbac:end
	// @feature:audit:start
	actor := &Actor{
		ID:    row.ID,
		Email: row.Email,
		// @feature:rbac:start
		RoleID: row.RoleID,
		// @feature:rbac:end
	}
	// @feature:audit:end
	run := func(q sqlc.Querier) (model.TokenPair, error) {
		// Keep consumed hashes until the family is retained by cleanup.
		now := timeutil.Now()
		familyExpires := now.Add(s.RefreshAbsolute)
		pair, tokenHash, familyID, err := s.issueTokenPair(row.ID, row.Email, roleID, "", s.idleExpiry(now, familyExpires))
		if err != nil {
			return model.TokenPair{}, err
		}
		if err = q.CreateRefreshFamily(ctx, sqlc.CreateRefreshFamilyParams{ID: familyID, UserID: row.ID, ExpiresAt: sql.NullTime{Time: familyExpires, Valid: true}}); err != nil {
			return model.TokenPair{}, err
		}
		err = q.CreateAuthRefreshToken(ctx, sqlc.CreateAuthRefreshTokenParams{FamilyID: familyID, UserID: row.ID, TokenHash: tokenHash, ExpiresAt: sql.NullTime{Time: pair.RefreshTokenExpiresAt, Valid: true}})
		return pair, err
	}
	// @feature:audit:start
	if s.Audit != nil {
		return audit.Mutate(ctx, s.Audit, p, actor, "LOGIN", func(q sqlc.Querier) (model.TokenPair, audit.Change, error) {
			pair, err := run(q)
			return pair, audit.Change{EntityID: row.ID}, err
		})
	}
	// @feature:audit:end
	var pair model.TokenPair
	if err = s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		var txErr error
		pair, txErr = run(q)
		return txErr
	}); err != nil {
		return model.TokenPair{}, fault.DB(err)
	}
	return pair, nil
}

func (s *Service) issueTokenPair(userID, email, roleID, familyID string, refreshExpiresAt time.Time) (model.TokenPair, []byte, string, error) {
	_ = roleID
	if familyID == "" {
		familyID = uuid.NewString()
	}
	refreshBytes := make([]byte, 32)
	if _, err := rand.Read(refreshBytes); err != nil {
		return model.TokenPair{}, nil, "", err
	}
	refreshToken := base64.RawURLEncoding.EncodeToString(refreshBytes)
	hash := sha256.Sum256([]byte(refreshToken))
	now := timeutil.Now()
	claims := Claims{
		ID:    userID,
		Email: email,
		// @feature:rbac:start
		RoleID: roleID,
		// @feature:rbac:end
		TokenUse:         "access",
		RegisteredClaims: jwt.RegisteredClaims{Issuer: s.Issuer, IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(accessTokenTTL))},
	}
	if s.Audience != "" {
		claims.Audience = jwt.ClaimStrings{s.Audience}
	}
	accessToken, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(s.Secret)
	if err != nil {
		return model.TokenPair{}, nil, "", err
	}
	return model.TokenPair{AccessToken: accessToken, RefreshToken: refreshToken, AccessTokenExpiresIn: int64(accessTokenTTL.Seconds()), RefreshTokenExpiresAt: refreshExpiresAt.UTC()}, hash[:], familyID, nil
}

// @feature:audit:start
type sessionSnapshot struct {
	ExpiresAt time.Time `json:"expiresAt"`
	Revoked   bool      `json:"revoked"`
}

// @feature:audit:end

func (s *Service) Refresh(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	raw string,
) (model.TokenPair, error) {
	hash := sha256.Sum256([]byte(raw))
	lookup, err := s.Queries.LookupAuthRefreshToken(ctx, hash[:])
	if errors.Is(err, sql.ErrNoRows) {
		return model.TokenPair{}, fault.New(fault.Unauthorized, "Invalid refresh token")
	}
	if err != nil {
		return model.TokenPair{}, fault.DB(err)
	}
	var pair model.TokenPair
	invalid := false
	// @feature:audit:start
	var actor *Actor
	mutated := false
	change := audit.Change{}
	behavior := "TOKEN_REFRESH"
	// @feature:audit:end
	pool := s.Pool
	// @feature:audit:start
	if pool == nil && s.Audit != nil {
		pool = s.Audit.Pool
	}
	// @feature:audit:end
	err = pool.Transaction(ctx, func(q sqlc.Querier) error {
		family, err := q.LockRefreshFamily(ctx, lookup.FamilyID)
		if errors.Is(err, sql.ErrNoRows) {
			invalid = true
			return nil
		}
		if err != nil {
			return err
		}
		stored, err := q.FindAuthRefreshTokenByHash(ctx, hash[:])
		if err != nil {
			return err
		}
		user, err := q.FindActiveUserByID(ctx, family.UserID)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		active := err == nil
		roleID := ""
		// @feature:rbac:start
		if active {
			roleID = user.RoleID
		}
		// @feature:rbac:end
		// @feature:audit:start
		if active {
			actor = &Actor{
				ID:    user.ID,
				Email: user.Email,
				// @feature:rbac:start
				RoleID: user.RoleID,
				// @feature:rbac:end
			}
		}
		// @feature:audit:end
		now := timeutil.Now()
		// @feature:audit:start
		before := sessionSnapshot{family.ExpiresAt.Time.UTC(), family.RevokedAt.Valid}
		after := before
		// @feature:audit:end
		if family.RevokedAt.Valid || !family.ExpiresAt.Time.After(now) || stored.RevokedAt.Valid || !stored.ExpiresAt.Time.After(now) || !active {
			invalid = true
			// @feature:audit:start
			behavior = "REFRESH_REPLAY"
			after.Revoked = true
			// @feature:audit:end
			if err = q.RevokeRefreshFamilyRecord(ctx, family.ID); err != nil {
				return err
			}
			if err = q.RevokeAuthRefreshFamily(ctx, family.ID); err != nil {
				return err
			}
		} else {
			// Rotation never extends the family: its expiry is the absolute lifetime.
			expires := sql.NullTime{Time: s.idleExpiry(now, family.ExpiresAt.Time.UTC()), Valid: true}
			var tokenHash []byte
			pair, tokenHash, _, err = s.issueTokenPair(user.ID, user.Email, roleID, family.ID, expires.Time)
			if err != nil {
				return err
			}
			if _, err = q.RevokeAuthRefreshToken(ctx, stored.ID); err != nil {
				return err
			}
			if err = q.CreateAuthRefreshToken(ctx, sqlc.CreateAuthRefreshTokenParams{FamilyID: family.ID, UserID: user.ID, TokenHash: tokenHash, ExpiresAt: expires}); err != nil {
				return err
			}
		}
		// @feature:audit:start
		change, err = audit.Capture(family.ID, &before, &after)
		if err != nil {
			return err
		}
		mutated = true
		if p.Mode == audit.Required && s.Audit != nil {
			return s.Audit.Write(ctx, q, p, actor, behavior, change)
		}
		// @feature:audit:end
		return nil
	})
	if err != nil {
		return model.TokenPair{}, fault.DB(err)
	}
	// @feature:audit:start
	if mutated && p.Mode == audit.Optional && s.Audit != nil {
		s.optionalSessionAudit(ctx, p, actor, behavior, change)
	}
	// @feature:audit:end
	if invalid {
		return model.TokenPair{}, fault.New(fault.Unauthorized, "Invalid or expired refresh token")
	}
	return pair, nil
}
func (s *Service) Logout(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	raw string,
) error {
	hash := sha256.Sum256([]byte(raw))
	lookup, err := s.Queries.LookupAuthRefreshToken(ctx, hash[:])
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fault.DB(err)
	}
	// @feature:audit:start
	changed := false
	change := audit.Change{}
	var actor *Actor
	// @feature:audit:end
	pool := s.Pool
	// @feature:audit:start
	if pool == nil && s.Audit != nil {
		pool = s.Audit.Pool
	}
	// @feature:audit:end
	err = pool.Transaction(ctx, func(q sqlc.Querier) error {
		family, err := q.LockRefreshFamily(ctx, lookup.FamilyID)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if family.RevokedAt.Valid {
			return nil
		}
		// @feature:audit:start
		user, err := q.FindActiveUserByID(ctx, family.UserID)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err == nil {
			actor = &Actor{
				ID:    user.ID,
				Email: user.Email,
				// @feature:rbac:start
				RoleID: user.RoleID,
				// @feature:rbac:end
			}
		}
		// @feature:audit:end
		if err = q.RevokeRefreshFamilyRecord(ctx, family.ID); err != nil {
			return err
		}
		if err = q.RevokeAuthRefreshFamily(ctx, family.ID); err != nil {
			return err
		}
		// @feature:audit:start
		before := sessionSnapshot{family.ExpiresAt.Time.UTC(), false}
		after := sessionSnapshot{family.ExpiresAt.Time.UTC(), true}
		change, err = audit.Capture(family.ID, &before, &after)
		if err != nil {
			return err
		}
		changed = true
		if p.Mode == audit.Required && s.Audit != nil {
			return s.Audit.Write(ctx, q, p, actor, "LOGOUT", change)
		}
		// @feature:audit:end
		return nil
	})
	if err != nil {
		return fault.DB(err)
	}
	// @feature:audit:start
	if changed && p.Mode == audit.Optional && s.Audit != nil {
		s.optionalSessionAudit(ctx, p, actor, "LOGOUT", change)
	}
	// @feature:audit:end
	return nil
}

// @feature:audit:start
func (s *Service) optionalSessionAudit(ctx context.Context, p audit.Policy, actor *Actor, behavior string, change audit.Change) {
	detached, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	if err := s.Audit.Write(detached, s.Queries, p, actor, behavior, change); err != nil {
		s.Audit.Log.Warn("optional session audit failed", "endpoint", p.ID)
	}
}

// @feature:audit:end

// Authenticate verifies the token and loads the active user.
func (s *Service) Authenticate(ctx context.Context, raw string) (*Actor, error) {
	claims, err := s.VerifyAccessToken(raw)
	if err != nil {
		return nil, err
	}
	return s.LoadActor(ctx, claims)
}

// VerifyAccessToken checks signature and claims only, with no database access,
// so the per-user rate limit can run before any query is made for the request.
func (s *Service) VerifyAccessToken(raw string) (*Claims, error) {
	deny := func() (*Claims, error) { return nil, fault.New(fault.Unauthorized, "Unauthorized") }
	if !strings.HasPrefix(raw, "Bearer ") {
		return deny()
	}
	claims := new(Claims)
	options := []jwt.ParserOption{jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired()}
	if s.Issuer != "" {
		options = append(options, jwt.WithIssuer(s.Issuer))
	}
	if s.Audience != "" {
		options = append(options, jwt.WithAudience(s.Audience))
	}
	token, err := jwt.ParseWithClaims(strings.TrimPrefix(raw, "Bearer "), claims, func(*jwt.Token) (any, error) { return s.Secret, nil }, options...)
	if err != nil || !token.Valid || claims.TokenUse != "access" || fault.UUID(claims.ID) != nil {
		return deny()
	}
	return claims, nil
}

// LoadActor resolves verified claims to the active user and its current role.
func (s *Service) LoadActor(ctx context.Context, claims *Claims) (*Actor, error) {
	row, err := s.Queries.FindActiveUserByID(ctx, claims.ID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, fault.New(fault.Unauthorized, "Unauthorized")
		}
		return nil, fault.DB(err)
	}
	return &Actor{
		ID:    row.ID,
		Email: row.Email,
		// @feature:rbac:start
		RoleID: row.RoleID,
		// @feature:rbac:end
		ExpiresAt: claims.ExpiresAt.Time,
	}, nil
}
func (s *Service) Authorize(ctx context.Context, actor *Actor, permission string) error {
	if permission == "" {
		return nil
	}
	// @feature:rbac:start
	allowed, err := s.Queries.UserHasPermission(ctx, sqlc.UserHasPermissionParams{ID: actor.ID, Name: permission})
	if err != nil {
		return fault.DB(err)
	}
	if !allowed {
		return fault.New(fault.Forbidden, "Forbidden")
	}
	// @feature:rbac:end
	_, _ = ctx, actor
	return nil
}
func (s *Service) Me(ctx context.Context, actor *Actor) (model.AuthUser, error) {
	r, err := s.Queries.FindUser(ctx, actor.ID)
	return projection.AuthUser(r), fault.DB(err)
}

// @feature:rbac:start
func (s *Service) PermissionNames(ctx context.Context, roleID string) ([]string, error) {
	rows, err := s.Queries.ListRolePermissions(ctx, roleID)
	names := make([]string, 0, len(rows))
	for _, row := range rows {
		names = append(names, row.Name)
	}
	return names, fault.DB(err)
}

// @feature:rbac:end
