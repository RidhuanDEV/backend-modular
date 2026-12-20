package httpapi

import (
	"context"
	// @feature:redis:start
	"net/http"
	// @feature:redis:end
	// @feature:redis && rbac:start
	"slices"
	// @feature:redis && rbac:end
	// @feature:redis:start

	"github.com/go-chi/chi/v5"
	// @feature:redis:end

	"github.com/RidhuanDEV/golang-backend/internal/auth"
	// @feature:redis:start
	"github.com/RidhuanDEV/golang-backend/internal/cache"
	// @feature:redis:end
	// @feature:redis && rbac:start
	"github.com/RidhuanDEV/golang-backend/internal/fault"
	// @feature:redis && rbac:end
)

// @feature:redis:start
type cachedUser struct {
	Email string `json:"email"`
	// @feature:rbac:start
	RoleID string `json:"roleId"`
	// @feature:rbac:end
}

type accessCache struct {
	users *cache.Access[cachedUser]
	// @feature:rbac:start
	// Renaming or deleting one permission can affect any role, so all roles share a marker.
	roles *cache.Access[[]string]
	// @feature:rbac:end
}

func (s *Server) newAccessCache() accessCache {
	client := s.Redis
	if !s.Config.CacheEnabled {
		client = nil
	}
	prefix := s.Config.RedisNamespace + ":access:v1:"
	return accessCache{
		users: cache.NewAccess[cachedUser](client, prefix+"user", s.Config.AccessCacheTTL, false, s.Logger),
		// @feature:rbac:start
		roles: cache.NewAccess[[]string](client, prefix+"role", s.Config.AccessCacheTTL, true, s.Logger),
		// @feature:rbac:end
	}
}

// clearAccess runs after a successful change, so the next request on any instance sees it.
func (s *Server) clearAccess(ctx context.Context, ep Endpoint, r *http.Request) {
	if ep.Method == http.MethodGet {
		return
	}
	switch ep.Module {
	case "user":
		if id := chi.URLParam(r, "id"); id != "" {
			s.access.users.Clear(ctx, id)
		}
	// @feature:rbac:start
	case "roles", "permissions":
		s.access.roles.Clear(ctx, "")
		// @feature:rbac:end
	}
}

// @feature:redis:end

// loadActor resolves verified claims to the active user. Live endpoints always read the database.
func (s *Server) loadActor(ctx context.Context, ep Endpoint, claims *auth.Claims) (*Actor, error) {
	// @feature:redis:start
	if !ep.Live {
		user, err := s.access.users.Get(ctx, claims.ID, func(ctx context.Context) (cachedUser, error) {
			actor, err := s.Auth.LoadActor(ctx, claims)
			if err != nil {
				return cachedUser{}, err
			}
			return cachedUser{
				Email: actor.Email,
				// @feature:rbac:start
				RoleID: actor.RoleID,
				// @feature:rbac:end
			}, nil
		})
		if err != nil {
			return nil, err
		}
		return &Actor{
			ID:    claims.ID,
			Email: user.Email,
			// @feature:rbac:start
			RoleID: user.RoleID,
			// @feature:rbac:end
			ExpiresAt: claims.ExpiresAt.Time,
		}, nil
	}
	// @feature:redis:end
	return s.Auth.LoadActor(ctx, claims)
}

func (s *Server) authorize(ctx context.Context, ep Endpoint, actor *Actor) error {
	// @feature:redis && rbac:start
	if !ep.Live && ep.Permission != "" {
		names, err := s.access.roles.Get(ctx, actor.RoleID, func(ctx context.Context) ([]string, error) {
			return s.Auth.PermissionNames(ctx, actor.RoleID)
		})
		if err != nil {
			return err
		}
		if !slices.Contains(names, ep.Permission) {
			return fault.New(fault.Forbidden, "Forbidden")
		}
		return nil
	}
	// @feature:redis && rbac:end
	return s.Auth.Authorize(ctx, actor, ep.Permission)
}
