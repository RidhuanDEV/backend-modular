from app.core.settings import Settings

# isort: off
# @feature:auth:start
import asyncio
from app.core.security import passwords
from app.modules.users.models import User

# @feature:auth:end
# @feature:rbac:start
from sqlalchemy import select
from app.modules.permissions.models import Permission
from app.modules.roles.models import Role, RolePermission

# @feature:rbac:end
# @feature:auth || redis:start
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from app.database.engine import create_database, sessions

# @feature:auth || redis:end
# @feature:redis:start
from app.platform.cache.models import CacheGeneration
# @feature:redis:end
# isort: on

# @feature:rbac:start
PERMISSIONS = (
    "manage_users",
    "manage_roles",
    "manage_permissions",
    # @feature:uploads:start
    "manage_uploads",
    # @feature:uploads:end
    # @feature:notifications:start
    "manage_notifications",
    # @feature:notifications:end
)
# @feature:rbac:end


async def seed(settings: Settings) -> None:
    # @feature:auth:start
    password = (
        settings.admin_password.get_secret_value() if settings.admin_password else ""
    )
    if len(password) < 12 or "CHANGE_ME" in password or "replace" in password:
        raise ValueError("ADMIN_PASSWORD requires a strong explicit value")
    encoded = await asyncio.to_thread(passwords.hash, password)
    # @feature:auth:end
    # @feature:auth || redis:start
    engine = create_database(settings)
    try:
        async with sessions(engine)() as session:
            # @feature:rbac:start
            for name in ("admin", "user"):
                if settings.db_provider == "postgresql":
                    await session.execute(
                        postgres_insert(Role)
                        .values(name=name)
                        .on_conflict_do_nothing(index_elements=[Role.name])
                    )
                else:
                    statement = mysql_insert(Role).values(name=name)
                    await session.execute(
                        statement.on_duplicate_key_update(name=statement.inserted.name)
                    )
            admin = await session.scalar(select(Role).where(Role.name == "admin"))
            if admin is None:
                raise RuntimeError("Admin role seed failed")
            for name in PERMISSIONS:
                if settings.db_provider == "postgresql":
                    await session.execute(
                        postgres_insert(Permission)
                        .values(name=name)
                        .on_conflict_do_nothing(index_elements=[Permission.name])
                    )
                else:
                    statement = mysql_insert(Permission).values(name=name)
                    await session.execute(
                        statement.on_duplicate_key_update(name=statement.inserted.name)
                    )
                permission = await session.scalar(
                    select(Permission).where(Permission.name == name)
                )
                if permission is None:
                    raise RuntimeError("Permission seed failed")
                if settings.db_provider == "postgresql":
                    await session.execute(
                        postgres_insert(RolePermission)
                        .values(role_id=admin.id, permission_id=permission.id)
                        .on_conflict_do_nothing()
                    )
                else:
                    grant = mysql_insert(RolePermission).values(
                        role_id=admin.id, permission_id=permission.id
                    )
                    await session.execute(
                        grant.on_duplicate_key_update(
                            permission_id=grant.inserted.permission_id
                        )
                    )
            # @feature:rbac:end
            # @feature:auth:start
            email = settings.admin_email.strip().lower()
            if settings.db_provider == "postgresql":
                await session.execute(
                    postgres_insert(User)
                    .values(
                        email=email,
                        password_hash=encoded,
                        # @feature:rbac:start
                        role_id=admin.id,
                        # @feature:rbac:end
                    )
                    .on_conflict_do_nothing(index_elements=[User.email])
                )
            else:
                user = mysql_insert(User).values(
                    email=email,
                    password_hash=encoded,
                    # @feature:rbac:start
                    role_id=admin.id,
                    # @feature:rbac:end
                )
                await session.execute(
                    user.on_duplicate_key_update(email=user.inserted.email)
                )
            # @feature:auth:end
            # @feature:redis:start
            if settings.db_provider == "postgresql":
                await session.execute(
                    postgres_insert(CacheGeneration)
                    .values(id=1, version=0)
                    .on_conflict_do_nothing()
                )
            else:
                generation = mysql_insert(CacheGeneration).values(id=1, version=0)
                await session.execute(
                    generation.on_duplicate_key_update(id=generation.inserted.id)
                )
            # @feature:redis:end
            await session.commit()
    finally:
        await engine.dispose()
    # @feature:auth || redis:end
    # @feature:!auth && !redis:start
    pass
    # @feature:!auth && !redis:end
