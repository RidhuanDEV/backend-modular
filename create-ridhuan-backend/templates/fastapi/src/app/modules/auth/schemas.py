from datetime import datetime
from uuid import UUID

from pydantic import Field, field_validator

from app.api.schemas import DTO
from app.core.inputs import Email, NewPassword


class Register(DTO):
    email: Email
    password: NewPassword

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class Login(Register):
    password: str = Field(min_length=1, max_length=1024)


class Refresh(DTO):
    # Optional so cookie mode can read the httpOnly cookie instead; the router enforces presence.
    refreshToken: str | None = Field(default=None, min_length=1, max_length=1024)


class AuthUser(DTO):
    id: UUID
    email: str
    # @feature:rbac:start
    roleId: UUID
    # @feature:rbac:end
    createdAt: datetime
    updatedAt: datetime


class CurrentUser(AuthUser):
    # @feature:rbac:start
    # Live grants for showing or hiding UI. Every endpoint still checks access.
    permissions: list[str]
    # @feature:rbac:end
    # @feature:!rbac:start
    pass
    # @feature:!rbac:end


class Tokens(DTO):
    token: str
    refreshToken: str


class PublicTokens(DTO):
    """refreshToken is omitted when REFRESH_TOKEN_TRANSPORT=cookie (sent as an httpOnly cookie)."""

    token: str
    refreshToken: str | None = None
