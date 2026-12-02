package httpapi

import (
	"github.com/RidhuanDEV/golang-backend/internal/app"
	"github.com/RidhuanDEV/golang-backend/internal/config"
	"github.com/RidhuanDEV/golang-backend/internal/db"
	// @feature:uploads:start
	"github.com/RidhuanDEV/golang-backend/internal/storage"
	// @feature:uploads:end
	"github.com/jackc/pgx/v5/pgxpool"
	// @feature:redis:start
	"github.com/redis/go-redis/v9"
	// @feature:redis:end
	"io"
	"log/slog"
)

// Nil pools are deliberate in transport-only tests: authenticated business paths
// are exercised separately against a real PostgreSQL database.
func newTestServer(
	c config.Config,
	pool *pgxpool.Pool,
	// @feature:redis:start
	client *redis.Client,
	// @feature:redis:end
	// @feature:uploads:start
	store storage.Storage,
	// @feature:uploads:end
	logger *slog.Logger,
) (*Server, error) {
	var connection db.Connection
	if pool != nil {
		connection = db.WrapPostgreSQL(pool)
	}
	services := app.New(
		c,
		connection,
		// @feature:uploads:start
		store,
		// @feature:uploads:end
		logger,
	)
	return NewServer(
		c,
		connection,
		// @feature:redis:start
		client,
		// @feature:redis:end
		services,
		logger,
	)
}
func testLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }
