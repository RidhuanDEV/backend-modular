package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/RidhuanDEV/golang-backend/internal/app"
	"github.com/RidhuanDEV/golang-backend/internal/config"
	"github.com/RidhuanDEV/golang-backend/internal/db"
	"github.com/RidhuanDEV/golang-backend/internal/httpapi"
	// @feature:uploads:start
	"github.com/RidhuanDEV/golang-backend/internal/storage"
	// @feature:uploads:end
	// @feature:otel:start
	"github.com/RidhuanDEV/golang-backend/internal/telemetry"
	// @feature:otel:end
	// @feature:redis:start
	"github.com/redis/go-redis/v9"
	// @feature:redis:end
)

func main() {
	if err := run(); err != nil {
		slog.Error("api failed", "error", err)
		os.Exit(1)
	}
}
func run() error {
	if err := config.LoadEnvironment(".env"); err != nil {
		return err
	}
	c, err := config.Load()
	if err != nil {
		return err
	}
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	initCtx, stopInit := context.WithTimeout(ctx, 10*time.Second)
	defer stopInit()
	// @feature:otel:start
	otelShutdown, err := telemetry.Setup(initCtx, c)
	if err != nil {
		return fmt.Errorf("OpenTelemetry setup: %w", err)
	}
	defer func() {
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := otelShutdown(shutdownCtx); err != nil {
			logger.Warn("OpenTelemetry shutdown failed", "error", err)
		}
	}()
	// @feature:otel:end
	pool, err := db.ConnectProvider(initCtx, c.DatabaseProvider, c.DatabaseURL)
	if err != nil {
		return fmt.Errorf("database connection: %w", err)
	}
	defer pool.Close()
	// @feature:redis:start
	var redisClient *redis.Client
	if c.CacheEnabled || c.RateStore == "redis" {
		options, err := redis.ParseURL(c.RedisURL)
		if err != nil {
			return err
		}
		options.ContextTimeoutEnabled = true
		options.DialTimeout = 500 * time.Millisecond
		options.ReadTimeout = 500 * time.Millisecond
		options.WriteTimeout = 500 * time.Millisecond
		options.MaxRetries = -1
		redisClient = redis.NewClient(options)
		defer redisClient.Close()
		if c.RateStore == "redis" {
			if err = redisClient.Ping(initCtx).Err(); err != nil {
				return fmt.Errorf("Redis rate store: %w", err)
			}
		}
	}
	// @feature:redis:end
	// @feature:uploads:start
	var fileStore storage.Storage
	if c.UploadEnabled {
		if c.UploadStorage == "s3" {
			fileStore, err = storage.NewS3(initCtx, c)
		} else {
			fileStore, err = storage.NewLocal(c.UploadLocalDir)
		}
		if err != nil {
			return err
		}
	}
	// @feature:uploads:end
	services := app.New(
		c,
		pool,
		// @feature:uploads:start
		fileStore,
		// @feature:uploads:end
		logger,
	)
	server, err := httpapi.NewServer(
		c,
		pool,
		// @feature:redis:start
		redisClient,
		// @feature:redis:end
		services,
		logger,
	)
	if err != nil {
		return err
	}
	var handler http.Handler = server.Router
	httpServer := &http.Server{Addr: fmt.Sprintf(":%d", c.Port), Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 20}
	logger.Info("HTTP server listening", "port", c.Port)
	return serve(ctx, httpServer, httpServer.ListenAndServe)
}

// Wait for active requests before run closes the database and storage dependencies.
func serve(ctx context.Context, server *http.Server, listen func() error) error {
	finished := make(chan error, 1)
	go func() { finished <- listen() }()
	select {
	case err := <-finished:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := server.Shutdown(shutdownCtx)
		if err != nil {
			_ = server.Close()
		}
		listenErr := <-finished
		if err != nil {
			return fmt.Errorf("HTTP shutdown: %w", err)
		}
		if !errors.Is(listenErr, http.ErrServerClosed) {
			return listenErr
		}
		return nil
	}
}
