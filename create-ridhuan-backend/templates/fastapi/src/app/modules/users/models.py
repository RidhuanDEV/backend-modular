from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import now
from app.database.base import Base, UTCInstant
from app.database.types import Guid

# isort: off
# @feature:rbac:start
from sqlalchemy import ForeignKey
from sqlalchemy.orm import relationship
from app.modules.roles.models import Role
# @feature:rbac:end
# isort: on


class User(Base):
    __tablename__ = "users"
    id: Mapped[UUID] = mapped_column(Guid(), primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    # @feature:rbac:start
    role_id: Mapped[UUID] = mapped_column(Guid(), ForeignKey("roles.id"), index=True)
    # @feature:rbac:end
    deleted_at: Mapped[datetime | None] = mapped_column(UTCInstant())
    created_at: Mapped[datetime] = mapped_column(UTCInstant(), default=now)
    updated_at: Mapped[datetime] = mapped_column(
        UTCInstant(), default=now, onupdate=now
    )
    # @feature:rbac:start
    role: Mapped[Role] = relationship(lazy="selectin")
    # @feature:rbac:end
