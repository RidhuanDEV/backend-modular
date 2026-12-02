from dataclasses import dataclass
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.registry import Policy
from app.api.schemas import DTO
from app.core.blocking import BlockingPool

# isort: off
# @feature:auth:start
from app.modules.users.models import User

# @feature:auth:end
# @feature:audit:start
from app.api.schemas import snapshot
from app.platform.audit.service import record

# @feature:audit:end
# @feature:redis:start
from app.platform.cache.service import invalidate
# @feature:redis:end
# isort: on


@dataclass(frozen=True)
class Context:
    session: AsyncSession
    policy: Policy
    # @feature:auth:start
    actor: User | None
    # @feature:auth:end
    request_id: str
    work: BlockingPool
    # @feature:auth:start
    token_expiry: int | None = None

    def require_actor(self) -> User:
        if self.actor is None:
            raise RuntimeError("Authenticated context required")
        return self.actor

    # @feature:auth:end

    async def commit(
        self,
        entity: UUID | None,
        before: DTO | None = None,
        after: DTO | None = None,
        *,
        invalidate_cache: bool = True,
        actor: UUID | None = None,
        behavior: str | None = None,
    ) -> None:
        # @feature:audit:start
        actor_id = actor
        # @feature:auth:start
        actor_id = actor or (self.actor.id if self.actor else None)
        # @feature:auth:end
        await record(
            self.session,
            self.policy,
            actor_id,
            entity,
            self.request_id,
            before=snapshot(before) if before else None,
            after=snapshot(after) if after else None,
            behavior=behavior,
        )
        # @feature:audit:end
        # @feature:redis:start
        if invalidate_cache:
            await invalidate(self.session)
        # @feature:redis:end
        await self.session.commit()
