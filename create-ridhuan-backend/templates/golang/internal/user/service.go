package user

import (
	"context"
	"database/sql"
	// @feature:audit:start
	"github.com/RidhuanDEV/golang-backend/internal/audit"
	// @feature:audit:end
	"github.com/RidhuanDEV/golang-backend/internal/db"
	"github.com/RidhuanDEV/golang-backend/internal/db/projection"
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	"github.com/RidhuanDEV/golang-backend/internal/fault"
	"github.com/RidhuanDEV/golang-backend/internal/model"
	// @feature:rbac:start
	"github.com/RidhuanDEV/golang-backend/internal/role"
	// @feature:rbac:end
	"golang.org/x/crypto/bcrypt"
)

type Service struct {
	Pool    db.Connection
	Queries sqlc.Querier
	// @feature:audit:start
	Audit *audit.Writer
	// @feature:audit:end
	// @feature:rbac:start
	Roles *role.Service
	// @feature:rbac:end
}

func (s *Service) enrich(ctx context.Context, out *model.User) error {
	// @feature:rbac:start
	r, err := s.Roles.Get(ctx, out.RoleID)
	if err != nil {
		return err
	}
	permissions := make([]model.NamedPermission, 0, len(r.Permissions))
	for _, p := range r.Permissions {
		permissions = append(permissions, p.Permission)
	}
	out.Role = &model.UserRole{ID: r.ID, Name: r.Name, Permissions: permissions}
	// @feature:rbac:end
	_, _ = ctx, out
	return nil
}
func (s *Service) Get(ctx context.Context, id string) (model.User, error) {
	if err := fault.UUID(id); err != nil {
		return model.User{}, err
	}
	row, err := s.Queries.FindUser(ctx, id)
	if err != nil {
		return model.User{}, fault.DB(err)
	}
	out := projection.User(row)
	return out, s.enrich(ctx, &out)
}
func (s *Service) List(ctx context.Context, page, limit int, search, sortBy, orderBy string) ([]model.User, model.Pagination, error) {
	if page < 1 || limit < 1 || limit > 100 || int64(page-1)*int64(limit) > 2147483647 {
		return nil, model.Pagination{}, fault.New(fault.Invalid, "Invalid pagination")
	}
	if sortBy == "" || sortBy == "created_at" {
		sortBy = "createdAt"
	}
	switch sortBy {
	case "createdAt", "updatedAt", "email":
	default:
		return nil, model.Pagination{}, fault.New(fault.Invalid, "Invalid sortBy")
	}
	if orderBy == "" {
		orderBy = "asc"
	}
	if orderBy != "asc" && orderBy != "desc" {
		return nil, model.Pagination{}, fault.New(fault.Invalid, "Invalid orderBy")
	}
	total, err := s.Queries.CountUsers(ctx, search)
	if err != nil {
		return nil, model.Pagination{}, fault.DB(err)
	}
	rows, err := s.Queries.ListUsers(ctx, sqlc.ListUsersParams{Search: search, SortBy: sortBy, Direction: orderBy, PageLimit: int32(limit), PageOffset: int32((page - 1) * limit)})
	if err != nil {
		return nil, model.Pagination{}, fault.DB(err)
	}
	out := make([]model.User, 0, len(rows))
	for _, r := range rows {
		value := projection.User(r)
		if err = s.enrich(ctx, &value); err != nil {
			return nil, model.Pagination{}, err
		}
		out = append(out, value)
	}
	pages := (int(total) + limit - 1) / limit
	return out, model.Pagination{Page: page, Limit: limit, TotalItems: int(total), TotalPages: pages, HasNextPage: page < pages, HasPrevPage: page > 1}, nil
}
func (s *Service) Create(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	b model.CreateUserBody,
) (model.User, error) {
	_ = actor
	if err := fault.Email(b.Email); err != nil {
		return model.User{}, err
	}
	// @feature:rbac:start
	if err := fault.UUID(b.RoleID); err != nil {
		return model.User{}, err
	}
	// @feature:rbac:end
	if len(b.Password) < 6 || len(b.Password) > 72 {
		return model.User{}, fault.New(fault.Invalid, "Password must contain 6-72 bytes")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(b.Password), 12)
	if err != nil {
		return model.User{}, fault.DB(err)
	}
	run := func(q sqlc.Querier) (model.User, error) {
		params := sqlc.CreateUserParams{Lower: b.Email, Password: string(hash)}
		// @feature:rbac:start
		if err := role.RoleWithinActor(ctx, q, actor, b.RoleID); err != nil {
			return model.User{}, err
		}
		params.RoleID = b.RoleID
		// @feature:rbac:end
		row, err := q.CreateUser(ctx, params)
		if err != nil {
			return model.User{}, fault.DB(err)
		}
		return projection.User(row), nil
	}
	var out model.User
	// @feature:audit:start
	if s.Audit != nil {
		out, err = audit.Mutate(ctx, s.Audit, p, actor, "CREATE", func(q sqlc.Querier) (model.User, audit.Change, error) {
			created, err := run(q)
			if err != nil {
				return model.User{}, audit.Change{}, err
			}
			change, err := audit.Capture(created.ID, (*model.User)(nil), &created)
			return created, change, err
		})
	} else {
		// @feature:audit:end
		err = fault.DB(s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
			var txErr error
			out, txErr = run(q)
			return txErr
		}))
		// @feature:audit:start
	}
	// @feature:audit:end
	if err != nil {
		return model.User{}, err
	}
	return s.Get(ctx, out.ID)
}
func (s *Service) Update(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	id string,
	b model.UpdateUserBody,
) (model.User, error) {
	_ = actor
	if err := fault.UUID(id); err != nil {
		return model.User{}, err
	}
	hasChanges := b.Email != nil
	// @feature:rbac:start
	hasChanges = hasChanges || b.RoleID != nil
	// @feature:rbac:end
	if !hasChanges {
		return model.User{}, fault.New(fault.Invalid, "No fields to update")
	}
	if b.Email != nil {
		if err := fault.Email(*b.Email); err != nil {
			return model.User{}, err
		}
	}
	// @feature:rbac:start
	if b.RoleID != nil {
		if err := fault.UUID(*b.RoleID); err != nil {
			return model.User{}, err
		}
	}
	// @feature:rbac:end
	run := func(q sqlc.Querier) (model.User, model.User, error) {
		old, err := q.LockUser(ctx, id)
		if err != nil {
			return model.User{}, model.User{}, fault.DB(err)
		}
		// @feature:rbac:start
		if err = role.RoleWithinActor(ctx, q, actor, old.RoleID); err != nil {
			return model.User{}, model.User{}, err
		}
		if b.RoleID != nil {
			if err = role.RoleWithinActor(ctx, q, actor, *b.RoleID); err != nil {
				return model.User{}, model.User{}, err
			}
		}
		roleChanged := b.RoleID != nil && *b.RoleID != old.RoleID
		holders := func() error { return nil }
		if roleChanged {
			if holders, err = role.GuardSystemPermissionHolders(ctx, q); err != nil {
				return model.User{}, model.User{}, err
			}
		}
		// @feature:rbac:end
		var email sql.NullString
		if b.Email != nil {
			email = sql.NullString{String: *b.Email, Valid: true}
		}
		params := sqlc.UpdateUserParams{ID: id, Email: email}
		// @feature:rbac:start
		params.RoleID = b.RoleID
		// @feature:rbac:end
		row, err := q.UpdateUser(ctx, params)
		if err != nil {
			return model.User{}, model.User{}, fault.DB(err)
		}
		// @feature:rbac:start
		if err = holders(); err != nil {
			return model.User{}, model.User{}, err
		}
		if roleChanged {
			if err = role.RevokeUserSessions(ctx, q, id); err != nil {
				return model.User{}, model.User{}, err
			}
		}
		// @feature:rbac:end
		return projection.User(old), projection.User(row), nil
	}
	var err error
	// @feature:audit:start
	if s.Audit != nil {
		_, err = audit.Mutate(ctx, s.Audit, p, actor, "UPDATE", func(q sqlc.Querier) (model.User, audit.Change, error) {
			before, out, err := run(q)
			if err != nil {
				return model.User{}, audit.Change{}, err
			}
			change, err := audit.Capture(id, &before, &out)
			return out, change, err
		})
	} else {
		// @feature:audit:end
		err = fault.DB(s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
			_, _, err := run(q)
			return err
		}))
		// @feature:audit:start
	}
	// @feature:audit:end
	if err != nil {
		return model.User{}, err
	}
	return s.Get(ctx, id)
}
func (s *Service) Delete(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	id string,
) error {
	if err := fault.UUID(id); err != nil {
		return err
	}
	if actor.ID == id {
		return fault.New(fault.Forbidden, "You cannot delete your own account.")
	}
	run := func(q sqlc.Querier) (model.User, error) {
		row, err := q.LockUser(ctx, id)
		if err != nil {
			return model.User{}, fault.DB(err)
		}
		// @feature:rbac:start
		if err = role.RoleWithinActor(ctx, q, actor, row.RoleID); err != nil {
			return model.User{}, err
		}
		holders, err := role.GuardSystemPermissionHolders(ctx, q)
		if err != nil {
			return model.User{}, err
		}
		// @feature:rbac:end
		if err = q.SoftDeleteUser(ctx, id); err != nil {
			return model.User{}, fault.DB(err)
		}
		// @feature:rbac:start
		if err = holders(); err != nil {
			return model.User{}, err
		}
		// @feature:rbac:end
		if err = q.RevokeUserRefreshFamilies(ctx, id); err != nil {
			return model.User{}, fault.DB(err)
		}
		if err = q.RevokeUserAuthRefreshTokens(ctx, id); err != nil {
			return model.User{}, fault.DB(err)
		}
		return projection.User(row), nil
	}
	// @feature:audit:start
	if s.Audit != nil {
		_, err := audit.Mutate(ctx, s.Audit, p, actor, "DELETE", func(q sqlc.Querier) (struct{}, audit.Change, error) {
			before, err := run(q)
			if err != nil {
				return struct{}{}, audit.Change{}, err
			}
			change, err := audit.Capture(id, &before, (*model.User)(nil))
			return struct{}{}, change, err
		})
		return err
	}
	// @feature:audit:end
	return fault.DB(s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		_, err := run(q)
		return err
	}))
}
