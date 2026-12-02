from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.settings import Settings

# isort: off
# @feature:auth || email-worker || audit:start
from datetime import timedelta
from sqlalchemy import select
from app.core.clock import now

# @feature:auth || email-worker || audit:end
# @feature:auth:start
from sqlalchemy import or_
from app.modules.auth.models import RefreshFamily

# @feature:auth:end
# @feature:audit:start
from app.platform.audit.models import ActivityLog

# @feature:audit:end
# @feature:email-worker:start
from app.platform.jobs.models import EmailJob

# @feature:email-worker:end
# @feature:otel:start
from app.platform.telemetry import instrument

# @feature:otel:end
# @feature:otel && auth || otel && email-worker || otel && audit:start
from app.platform.telemetry import cleanup_items
# @feature:otel && auth || otel && email-worker || otel && audit:end
# isort: on


# @feature:otel:start
@instrument("cleanup")
# @feature:otel:end
async def cleanup_rows(
    factory: async_sessionmaker[AsyncSession], settings: Settings, apply: bool
) -> None:
    # @feature:auth || email-worker || audit:start
    # Lock and delete one bounded batch per kind. Schedule repeatedly to drain.
    instant = now()
    families_count = 0
    jobs_count = 0
    logs_count = 0
    async with factory() as session, session.begin():
        # @feature:auth:start
        families = list(
            await session.scalars(
                select(RefreshFamily)
                .where(
                    or_(
                        RefreshFamily.revoked_at
                        < instant - timedelta(days=settings.cleanup_session_days),
                        (RefreshFamily.revoked_at.is_(None))
                        & (
                            RefreshFamily.expires_at
                            < instant - timedelta(days=settings.cleanup_session_days)
                        ),
                    )
                )
                .order_by(RefreshFamily.id)
                .limit(settings.cleanup_batch_size)
                .with_for_update(skip_locked=True)
            )
        )
        families_count = len(families)
        # @feature:auth:end
        # @feature:email-worker:start
        jobs = list(
            await session.scalars(
                select(EmailJob)
                .where(
                    EmailJob.status.in_(("SENT", "FAILED")),
                    EmailJob.completed_at
                    < instant - timedelta(days=settings.cleanup_outbox_days),
                )
                .order_by(EmailJob.id)
                .limit(settings.cleanup_batch_size)
                .with_for_update(skip_locked=True)
            )
        )
        jobs_count = len(jobs)
        # @feature:email-worker:end
        # @feature:audit:start
        logs = (
            list(
                await session.scalars(
                    select(ActivityLog)
                    .where(
                        ActivityLog.created_at
                        < instant - timedelta(days=settings.cleanup_audit_days)
                    )
                    .order_by(ActivityLog.id)
                    .limit(settings.cleanup_batch_size)
                    .with_for_update(skip_locked=True)
                )
            )
            if settings.cleanup_audit_enabled
            else []
        )
        logs_count = len(logs)
        # @feature:audit:end
        print(
            f"{'delete' if apply else 'candidate'} families={families_count} outbox={jobs_count} audit={logs_count}"
        )
        if apply:
            # @feature:auth:start
            for family in families:
                await session.delete(family)
            # @feature:auth:end
            # @feature:email-worker:start
            for job in jobs:
                await session.delete(job)
            # @feature:email-worker:end
            # @feature:audit:start
            for log in logs:
                await session.delete(log)
            # @feature:audit:end
    # @feature:otel && auth:start
    cleanup_items("family", families_count, apply)
    # @feature:otel && auth:end
    # @feature:otel && email-worker:start
    cleanup_items("outbox", jobs_count, apply)
    # @feature:otel && email-worker:end
    # @feature:otel && audit:start
    cleanup_items("audit", logs_count, apply)
    # @feature:otel && audit:end
    # @feature:auth || email-worker || audit:end
    # @feature:!auth && !email-worker && !audit:start
    pass
    # @feature:!auth && !email-worker && !audit:end
