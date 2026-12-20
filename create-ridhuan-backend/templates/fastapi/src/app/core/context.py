from dataclasses import dataclass
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.registry import Policy
from app.api.schemas import DTO
from app.core.blocking import BlockingPool

# isort: off
# @feature:auth:start
from app.core.errors import ApiError
from app.modules.users.models import User
from app.modules.users.repository import user_by_id

# @feature:auth:end
# @feature:redis && auth:start
from app.modules.users.access import AccessCache

# @feature:redis && auth:end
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
    actor_id: UUID | None
    # Set only when access was checked in the database.
    actor: User | None
    # @feature:auth:end
    request_id: str
    work: BlockingPool
    # @feature:redis && auth:start
    access: AccessCache
    # @feature:redis && auth:end
    # @feature:auth:start
    token_expiry: int | None = None

    def require_actor_id(self) -> UUID:
        if self.actor_id is None:
            raise RuntimeError("Authenticated context required")
        return self.actor_id

    async def current_user(self) -> User:
        """Loads the caller with live grants. Use require_actor_id() when the ID is enough."""
        if self.actor is not None:
            return self.actor
        user = await user_by_id(self.session, self.require_actor_id())
        if user is None:
            raise ApiError(401, "User unavailable")
        return user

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
        actor_id = actor or self.actor_id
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
        # @feature:redis && auth:start
        if self.policy.module == "user" and entity is not None:
            await self.access.users.clear(entity)
        # @feature:redis && auth:end
        # @feature:redis && rbac:start
        # Renaming or deleting one permission can affect any role, so all roles share a marker.
        if self.policy.module in {"roles", "permissions"}:
            await self.access.roles.clear()
        # @feature:redis && rbac:end
