# @feature:redis:start
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.settings import Settings
from app.modules.users.models import User
from app.platform.cache.access import AccessEntries, ActiveUser

# isort: off
# @feature:rbac:start
from app.modules.permissions.models import Permission
from app.modules.roles.models import RolePermission
from app.platform.cache.access import RoleGrants

# @feature:rbac:end
# isort: on


async def load_user(session: AsyncSession, id: UUID) -> ActiveUser | None:
    row = (
        await session.execute(
            select(
                User.email,
                # @feature:rbac:start
                User.role_id,
                # @feature:rbac:end
            ).where(User.id == id, User.deleted_at.is_(None))
        )
    ).one_or_none()
    if row is None:
        return None
    return ActiveUser(
        email=row.email,
        # @feature:rbac:start
        role_id=row.role_id,
        # @feature:rbac:end
    )


# @feature:rbac:start
async def load_role(session: AsyncSession, id: UUID) -> RoleGrants:
    names = await session.scalars(
        select(Permission.name)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .where(RolePermission.role_id == id)
    )
    return RoleGrants(permissions=frozenset(names))


# @feature:rbac:end


class AccessCache:
    def __init__(
        self,
        settings: Settings,
        redis: Redis,
        sessions: async_sessionmaker[AsyncSession],
    ) -> None:
        self.users = AccessEntries(
            settings, redis, sessions, "user", ActiveUser, load_user
        )
        # @feature:rbac:start
        # Renaming or deleting one permission can affect any role, so all roles share a marker.
        self.roles = AccessEntries(
            settings,
            redis,
            sessions,
            "role",
            RoleGrants,
            load_role,
            shared_marker=True,
        )
        # @feature:rbac:end


# @feature:redis:end
