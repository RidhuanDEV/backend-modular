from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import now
from app.modules.auth.models import RefreshFamily, RefreshToken
from app.modules.users.models import User


async def user_by_id(
    session: AsyncSession, id: UUID, *, lock: bool = False
) -> User | None:
    statement = select(User).where(User.id == id, User.deleted_at.is_(None))
    if lock:
        statement = statement.execution_options(
            populate_existing=True
        ).with_for_update()
    return await session.scalar(statement)


async def user_by_email(session: AsyncSession, email: str) -> User | None:
    return await session.scalar(select(User).where(User.email == email))


async def revoke_user_sessions(session: AsyncSession, user_id: UUID) -> None:
    """Access changed: every refresh session must re-authenticate under the new rules."""
    instant = now()
    await session.execute(
        update(RefreshFamily)
        .where(RefreshFamily.user_id == user_id, RefreshFamily.revoked_at.is_(None))
        .values(revoked_at=instant)
    )
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=instant)
    )
