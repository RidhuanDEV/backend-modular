from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.api.schemas import DTO
from app.core.inputs import Email
from app.modules.auth.schemas import AuthUser, Register
from app.modules.users.models import User

# isort: off
# @feature:rbac:start
from app.modules.roles.schemas import PermissionBrief
# @feature:rbac:end
# isort: on


# @feature:rbac:start
class UserRole(DTO):
    id: UUID
    name: str
    permissions: list[PermissionBrief]


# @feature:rbac:end


class UserResponse(AuthUser):
    # @feature:rbac:start
    role: UserRole
    # @feature:rbac:end
    # @feature:!rbac:start
    pass
    # @feature:!rbac:end


class CreateUser(Register):
    # @feature:rbac:start
    roleId: UUID
    # @feature:rbac:end
    # @feature:!rbac:start
    pass
    # @feature:!rbac:end


class UpdateUser(DTO):
    email: Email | None = None
    # @feature:rbac:start
    roleId: UUID | None = None
    # @feature:rbac:end

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        if value is None:
            raise ValueError("Email cannot be null")
        return value.strip().lower() if isinstance(value, str) else value

    # @feature:rbac:start
    @field_validator("roleId", mode="before")
    @classmethod
    def role_not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("Role cannot be null")
        return value

    # @feature:rbac:end


class UserQuery(DTO):
    page: int = Field(default=1, ge=1)
    limit: int = Field(default=10, ge=1, le=100)
    sortBy: Literal["email", "createdAt", "updatedAt"] = "createdAt"
    orderBy: Literal["asc", "desc"] = "desc"
    search: str = Field(default="", max_length=255)
    fields: str | None = Field(default=None, max_length=128)

    @field_validator("fields")
    @classmethod
    def public_fields(cls, value: str | None) -> str | None:
        # @feature:!rbac:start
        allowed = ("id", "email")
        # @feature:!rbac:end
        # @feature:rbac:start
        allowed = ("id", "email", "roleId")
        # @feature:rbac:end
        if value is not None and (
            not value or any(field not in allowed for field in value.split(","))
        ):
            raise ValueError(f"fields allows only {','.join(allowed)}")
        return value


class UserProjection(DTO):
    id: UUID | None = None
    email: str | None = None
    # @feature:rbac:start
    roleId: UUID | None = None
    # @feature:rbac:end


class Pagination(DTO):
    page: int
    limit: int
    totalItems: int
    totalPages: int
    hasNextPage: bool
    hasPrevPage: bool


class UserList(DTO):
    success: bool = True
    data: list[UserResponse | UserProjection]
    meta: Pagination


def public_user(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        # @feature:rbac:start
        roleId=user.role_id,
        # @feature:rbac:end
        createdAt=user.created_at,
        updatedAt=user.updated_at,
        # @feature:rbac:start
        role=UserRole(
            id=user.role.id,
            name=user.role.name,
            permissions=[
                PermissionBrief(id=grant.permission_id, name=grant.permission.name)
                for grant in user.role.grants
            ],
        ),
        # @feature:rbac:end
    )


def project_user(user: User, fields: str | None) -> UserResponse | UserProjection:
    if fields is None:
        return public_user(user)
    selected = set(fields.split(","))
    response = UserProjection()
    if "id" in selected:
        response.id = user.id
    if "email" in selected:
        response.email = user.email
    # @feature:rbac:start
    if "roleId" in selected:
        response.roleId = user.role_id
    # @feature:rbac:end
    return response
