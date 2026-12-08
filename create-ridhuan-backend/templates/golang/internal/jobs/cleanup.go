package jobs

import (
	"context"
	// @feature:auth || email-worker || audit:start
	"database/sql"
	"github.com/RidhuanDEV/golang-backend/internal/timeutil"
	// @feature:auth || email-worker || audit:end
	"fmt"
	"github.com/RidhuanDEV/golang-backend/internal/config"
	"github.com/RidhuanDEV/golang-backend/internal/db"
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	// @feature:otel:start
	"github.com/RidhuanDEV/golang-backend/internal/telemetry"
	// @feature:otel:end
	// @feature:auth || email-worker || audit:start
	"time"
	// @feature:auth || email-worker || audit:end
)

// @feature:auth || email-worker || audit:start
func instant(value time.Time) sql.NullTime { return sql.NullTime{Time: value.UTC(), Valid: true} }

// @feature:auth || email-worker || audit:end

func Cleanup(ctx context.Context, pool db.Connection, c config.Operations, apply bool) error {
	// @feature:otel:start
	ctx, span := telemetry.Start(ctx, "cleanup")
	defer span.End()
	// @feature:otel:end
	var familyCount, emailCount, logCount int64
	// @feature:auth || email-worker || audit:start
	now := timeutil.Now()
	// @feature:auth || email-worker || audit:end
	err := pool.Transaction(ctx, func(q sqlc.Querier) error {
		_ = q
		_ = c
		_ = apply
		var families, emails, logs []string
		// @feature:auth || email-worker || audit:start
		var err error
		// @feature:auth || email-worker || audit:end
		// @feature:auth:start
		families, err = q.CleanupFamilies(ctx, sqlc.CleanupFamiliesParams{Cutoff: instant(now.Add(-time.Duration(c.SessionDays) * 24 * time.Hour)), BatchSize: int32(c.BatchSize)})
		if err != nil {
			return err
		}
		// @feature:auth:end
		// @feature:email-worker:start
		emails, err = q.CleanupEmail(ctx, sqlc.CleanupEmailParams{Cutoff: instant(now.Add(-time.Duration(c.OutboxDays) * 24 * time.Hour)), BatchSize: int32(c.BatchSize)})
		if err != nil {
			return err
		}
		// @feature:email-worker:end
		// @feature:audit:start
		if c.AuditEnabled {
			logs, err = q.CleanupAudit(ctx, sqlc.CleanupAuditParams{Cutoff: instant(now.Add(-time.Duration(c.AuditDays) * 24 * time.Hour)), BatchSize: int32(c.BatchSize)})
			if err != nil {
				return err
			}
		}
		// @feature:audit:end
		if apply {
			// @feature:auth:start
			for _, id := range families {
				if err = q.DeleteFamily(ctx, id); err != nil {
					return err
				}
			}
			// @feature:auth:end
			// @feature:email-worker:start
			for _, id := range emails {
				if err = q.DeleteEmail(ctx, id); err != nil {
					return err
				}
			}
			// @feature:email-worker:end
			// @feature:audit:start
			for _, id := range logs {
				if err = q.DeleteAudit(ctx, id); err != nil {
					return err
				}
			}
			// @feature:audit:end
		}
		familyCount, emailCount, logCount = int64(len(families)), int64(len(emails)), int64(len(logs))
		fmt.Printf("apply=%t families=%d outbox=%d audit=%d\n", apply, len(families), len(emails), len(logs))
		return nil
	})
	if err == nil {
		// @feature:otel:start
		telemetry.Cleanup(ctx, "family", familyCount, apply)
		telemetry.Cleanup(ctx, "outbox", emailCount, apply)
		telemetry.Cleanup(ctx, "audit", logCount, apply)
		// @feature:otel:end
		_, _, _ = familyCount, emailCount, logCount
	}
	return err
}
