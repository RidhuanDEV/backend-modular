using Microsoft.EntityFrameworkCore;
using ModularBackend.Infrastructure.Configuration;
// @feature:otel:start
using ModularBackend.Infrastructure.Observability;
// @feature:otel:end
using ModularBackend.Infrastructure.Persistence;
using MySql.EntityFrameworkCore.Extensions;

namespace ModularBackend.Infrastructure.Jobs;

public static class Retention
{
    public static async Task CleanupAsync(
        BackendDbContext db,
        CleanupOptions options,
        bool apply,
        CancellationToken ct
    )
    {
        // @feature:otel:start
        using var activity = BackendTelemetry.Source.StartActivity("cleanup");
        activity?.SetTag("operationId", "operations.cleanup");
        // @feature:otel:end
        await using var tx = await db.Database.BeginTransactionAsync(
            System.Data.IsolationLevel.ReadCommitted,
            ct
        );
        var now = DateTimeOffset.UtcNow;
        var familyCount = 0;
        var jobCount = 0;
        var auditCount = 0;
        // @feature:auth:start
        var familyCutoff = now.AddDays(-options.SessionDays);
        var families = await (
            db.Database.IsMySql()
                ? db.RefreshFamilies.FromSqlInterpolated(
                    $"SELECT * FROM refresh_families WHERE RevokedAt<{familyCutoff.UtcDateTime} OR (RevokedAt IS NULL AND ExpiresAt<{familyCutoff.UtcDateTime}) ORDER BY Id LIMIT {options.BatchSize} FOR UPDATE SKIP LOCKED"
                )
                : db.RefreshFamilies.FromSqlInterpolated(
                    $"SELECT * FROM refresh_families WHERE \"RevokedAt\"<{familyCutoff} OR (\"RevokedAt\" IS NULL AND \"ExpiresAt\"<{familyCutoff}) ORDER BY \"Id\" LIMIT {options.BatchSize} FOR UPDATE SKIP LOCKED"
                )
        ).ToListAsync(ct);
        familyCount = families.Count;
        // @feature:auth:end
        // @feature:email-worker:start
        var jobCutoff = now.AddDays(-options.OutboxDays);
        var jobs = await (
            db.Database.IsMySql()
                ? db.EmailJobs.FromSqlInterpolated(
                    $"SELECT * FROM email_jobs WHERE Status IN ('SENT','FAILED') AND CompletedAt<{jobCutoff.UtcDateTime} ORDER BY Id LIMIT {options.BatchSize} FOR UPDATE SKIP LOCKED"
                )
                : db.EmailJobs.FromSqlInterpolated(
                    $"SELECT * FROM email_jobs WHERE \"Status\" IN ('SENT','FAILED') AND \"CompletedAt\"<{jobCutoff} ORDER BY \"Id\" LIMIT {options.BatchSize} FOR UPDATE SKIP LOCKED"
                )
        ).ToListAsync(ct);
        jobCount = jobs.Count;
        // @feature:email-worker:end
        // @feature:audit:start
        var auditCutoff = now.AddDays(-options.AuditDays);
        var logs = options.AuditEnabled
            ? await (
                db.Database.IsMySql()
                    ? db.ActivityLogs.FromSqlInterpolated(
                        $"SELECT * FROM activity_logs WHERE CreatedAt<{auditCutoff.UtcDateTime} ORDER BY Id LIMIT {options.BatchSize} FOR UPDATE SKIP LOCKED"
                    )
                    : db.ActivityLogs.FromSqlInterpolated(
                        $"SELECT * FROM activity_logs WHERE \"CreatedAt\"<{auditCutoff} ORDER BY \"Id\" LIMIT {options.BatchSize} FOR UPDATE SKIP LOCKED"
                    )
            ).ToListAsync(ct)
            : [];
        auditCount = logs.Count;
        // @feature:audit:end
        if (apply)
        {
            // @feature:auth:start
            db.RefreshFamilies.RemoveRange(families);
            // @feature:auth:end
            // @feature:email-worker:start
            db.EmailJobs.RemoveRange(jobs);
            // @feature:email-worker:end
            // @feature:audit:start
            db.ActivityLogs.RemoveRange(logs);
            // @feature:audit:end
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);
        // @feature:otel:start
        foreach (
            var pair in new[]
            {
                ("family", familyCount),
                ("outbox", jobCount),
                ("audit", auditCount),
            }
        )
            BackendTelemetry.Cleanup.Add(
                pair.Item2,
                new KeyValuePair<string, object?>("kind", pair.Item1),
                new KeyValuePair<string, object?>("apply", apply)
            );
        // @feature:otel:end
        Console.WriteLine(
            $"apply={apply} families={familyCount} outbox={jobCount} audit={auditCount}"
        );
    }
}
