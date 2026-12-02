package app

import (
	// @feature:auth:start
	"time"
	// @feature:auth:end

	// @feature:audit:start
	"github.com/RidhuanDEV/golang-backend/internal/audit"
	// @feature:audit:end
	// @feature:auth:start
	"github.com/RidhuanDEV/golang-backend/internal/auth"
	// @feature:auth:end
	"github.com/RidhuanDEV/golang-backend/internal/config"
	"github.com/RidhuanDEV/golang-backend/internal/db"
	// @feature:auth || rbac || uploads:start
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	// @feature:auth || rbac || uploads:end
	// @feature:rbac:start
	"github.com/RidhuanDEV/golang-backend/internal/permission"
	"github.com/RidhuanDEV/golang-backend/internal/role"
	// @feature:rbac:end
	// @feature:uploads:start
	"github.com/RidhuanDEV/golang-backend/internal/storage"
	"github.com/RidhuanDEV/golang-backend/internal/upload"
	// @feature:uploads:end
	// @feature:auth:start
	"github.com/RidhuanDEV/golang-backend/internal/user"
	// @feature:auth:end
	"log/slog"
)

type Services struct {
	// @feature:auth:start
	Auth  *auth.Service
	Users *user.Service
	// @feature:auth:end
	// @feature:rbac:start
	Roles       *role.Service
	Permissions *permission.Service
	// @feature:rbac:end
	// @feature:uploads:start
	Uploads *upload.Service
	// @feature:uploads:end
	// @feature:audit:start
	Audit *audit.Writer
	// @feature:audit:end
}

func New(
	c config.Config,
	pool db.Connection,
	// @feature:uploads:start
	store storage.Storage,
	// @feature:uploads:end
	logger *slog.Logger,
) Services {
	_, _, _ = c, pool, logger
	// @feature:auth || rbac || uploads:start
	var q sqlc.Querier = sqlc.New(nil)
	if pool != nil {
		q = pool.Queries()
	}
	// @feature:auth || rbac || uploads:end
	// @feature:audit:start
	a := &audit.Writer{Pool: pool, Log: logger}
	// @feature:audit:end
	// @feature:rbac:start
	r := &role.Service{
		Pool:    pool,
		Queries: q,
		// @feature:audit:start
		Audit: a,
		// @feature:audit:end
	}
	// @feature:rbac:end
	return Services{
		// @feature:auth:start
		Auth: &auth.Service{
			Pool:    pool,
			Queries: q,
			// @feature:audit:start
			Audit: a,
			// @feature:audit:end
			Secret:          []byte(c.JWTSecret),
			Issuer:          c.JWTIssuer,
			Audience:        c.JWTAudience,
			RefreshIdle:     days(c.RefreshIdleDays),
			RefreshAbsolute: days(c.RefreshAbsoluteDays),
		},
		Users: &user.Service{
			Pool:    pool,
			Queries: q,
			// @feature:audit:start
			Audit: a,
			// @feature:audit:end
			// @feature:rbac:start
			Roles: r,
			// @feature:rbac:end
		},
		// @feature:auth:end
		// @feature:rbac:start
		Roles: r,
		Permissions: &permission.Service{
			Pool:    pool,
			Queries: q,
			// @feature:audit:start
			Audit: a,
			// @feature:audit:end
		},
		// @feature:rbac:end
		// @feature:uploads:start
		Uploads: &upload.Service{
			Pool:    pool,
			Queries: q,
			// @feature:audit:start
			Audit: a,
			// @feature:audit:end
			Storage: store,
			Kind:    c.UploadStorage,
			Log:     logger,
		},
		// @feature:uploads:end
		// @feature:audit:start
		Audit: a,
		// @feature:audit:end
	}
}

// @feature:auth:start
func days(n int) time.Duration { return time.Duration(n) * 24 * time.Hour }

// @feature:auth:end
