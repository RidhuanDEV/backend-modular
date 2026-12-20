from dataclasses import dataclass, replace
from enum import StrEnum
from types import MappingProxyType
from typing import Literal

from pydantic import BaseModel, ConfigDict, TypeAdapter

from app.core.settings import Settings

AuditMode = Literal["required", "optional", "none"]
RateGroup = Literal[
    # @feature:auth:start
    "auth",
    # @feature:auth:end
    "public",
    "internal",
]
CacheMode = Literal["read", "off"]
# @feature:rbac:start
PermissionName = Literal[
    "manage_users",
    "manage_roles",
    "manage_permissions",
    # @feature:uploads:start
    "manage_uploads",
    # @feature:uploads:end
    # @feature:notifications:start
    "manage_notifications",
    # @feature:notifications:end
]
# @feature:rbac:end


class EndpointId(StrEnum):
    HEALTH = "health.get"
    LIVE = "live.get"
    READY = "ready.get"
    DOCS_SPEC = "docs.spec"
    DOCS_MODULE = "docs.moduleSpec"
    DOCS_UI = "docs.ui"
    # @feature:auth:start
    REGISTER = "auth.register"
    LOGIN = "auth.login"
    REFRESH = "auth.refresh"
    LOGOUT = "auth.logout"
    ME = "auth.me"
    USER_LIST = "user.list"
    USER_GET = "user.get"
    USER_CREATE = "user.create"
    USER_UPDATE = "user.update"
    USER_DELETE = "user.delete"
    # @feature:auth:end
    # @feature:rbac:start
    ROLE_LIST = "role.list"
    ROLE_GET = "role.get"
    ROLE_CREATE = "role.create"
    ROLE_UPDATE = "role.update"
    ROLE_DELETE = "role.delete"
    ROLE_GRANTS = "role.assignPermissions"
    PERMISSION_LIST = "permission.list"
    PERMISSION_GET = "permission.get"
    PERMISSION_CREATE = "permission.create"
    PERMISSION_UPDATE = "permission.update"
    PERMISSION_DELETE = "permission.delete"
    # @feature:rbac:end
    # @feature:uploads:start
    UPLOAD_CREATE = "upload.create"
    UPLOAD_GET = "upload.get"
    # @feature:uploads:end
    # @feature:notifications:start
    NOTIFICATION_CREATE = "notification.create"
    NOTIFICATION_LIST = "notification.list"
    NOTIFICATION_READ = "notification.read"
    NOTIFICATION_STREAM = "notification.stream"
    # @feature:notifications:end


@dataclass(frozen=True)
class Policy:
    id: EndpointId
    method: Literal["GET", "POST", "PATCH", "DELETE"]
    path: str
    module: str
    status: int = 200
    audit: AuditMode = "none"
    rate: RateGroup = "internal"
    cache: CacheMode = "off"
    authenticated: bool = True
    permission: str | None = None
    # @feature:auth:start
    # Check the user and permissions in the database on every call instead of the access
    # cache. Set it on sensitive actions such as access changes, payments or refunds.
    live: bool = False
    # @feature:auth:end

    @property
    def audit_capability(self) -> Literal["mutation", "none"]:
        return "mutation" if self.id in AUDIT_MUTATIONS else "none"


AUDIT_MUTATIONS: frozenset[EndpointId] = frozenset(
    [
        # @feature:audit && auth:start
        EndpointId.REGISTER,
        EndpointId.LOGIN,
        EndpointId.REFRESH,
        EndpointId.LOGOUT,
        EndpointId.USER_CREATE,
        EndpointId.USER_UPDATE,
        EndpointId.USER_DELETE,
        # @feature:audit && auth:end
        # @feature:audit && rbac:start
        EndpointId.ROLE_CREATE,
        EndpointId.ROLE_UPDATE,
        EndpointId.ROLE_DELETE,
        EndpointId.ROLE_GRANTS,
        EndpointId.PERMISSION_CREATE,
        EndpointId.PERMISSION_UPDATE,
        EndpointId.PERMISSION_DELETE,
        # @feature:audit && rbac:end
        # @feature:audit && uploads:start
        EndpointId.UPLOAD_CREATE,
        # @feature:audit && uploads:end
        # @feature:audit && notifications:start
        EndpointId.NOTIFICATION_CREATE,
        EndpointId.NOTIFICATION_READ,
        # @feature:audit && notifications:end
    ]
)

_policies = [
    Policy(
        EndpointId.HEALTH,
        "GET",
        "/health",
        "system",
        rate="public",
        authenticated=False,
    ),
    Policy(
        EndpointId.LIVE, "GET", "/live", "system", rate="public", authenticated=False
    ),
    Policy(
        EndpointId.READY, "GET", "/ready", "system", rate="public", authenticated=False
    ),
    Policy(
        EndpointId.DOCS_SPEC,
        "GET",
        "/docs/openapi.json",
        "docs",
        rate="public",
        authenticated=False,
    ),
    Policy(
        EndpointId.DOCS_MODULE,
        "GET",
        "/docs/specs/{module}.json",
        "docs",
        rate="public",
        authenticated=False,
    ),
    Policy(
        EndpointId.DOCS_UI, "GET", "/docs", "docs", rate="public", authenticated=False
    ),
    # @feature:auth:start
    Policy(
        EndpointId.REGISTER,
        "POST",
        "/api/auth/register",
        "auth",
        status=201,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        rate="auth",
        authenticated=False,
    ),
    Policy(
        EndpointId.LOGIN,
        "POST",
        "/api/auth/login",
        "auth",
        # @feature:audit:start
        audit="optional",
        # @feature:audit:end
        rate="auth",
        authenticated=False,
    ),
    Policy(
        EndpointId.REFRESH,
        "POST",
        "/api/auth/refresh",
        "auth",
        # @feature:audit:start
        audit="optional",
        # @feature:audit:end
        rate="auth",
        authenticated=False,
    ),
    Policy(
        EndpointId.LOGOUT,
        "POST",
        "/api/auth/logout",
        "auth",
        status=204,
        # @feature:audit:start
        audit="optional",
        # @feature:audit:end
        rate="auth",
        authenticated=False,
    ),
    Policy(EndpointId.ME, "GET", "/api/auth/me", "auth"),
    Policy(
        EndpointId.USER_LIST,
        "GET",
        "/api/users",
        "user",
        # @feature:rbac:start
        permission="manage_users",
        # @feature:rbac:end
    ),
    Policy(
        EndpointId.USER_GET,
        "GET",
        "/api/users/{id}",
        "user",
        # @feature:redis:start
        cache="read",
        # @feature:redis:end
        # @feature:rbac:start
        permission="manage_users",
        # @feature:rbac:end
    ),
    Policy(
        EndpointId.USER_CREATE,
        "POST",
        "/api/users",
        "user",
        status=201,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        # @feature:rbac:start
        permission="manage_users",
        # @feature:rbac:end
        live=True,
    ),
    Policy(
        EndpointId.USER_UPDATE,
        "PATCH",
        "/api/users/{id}",
        "user",
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        # @feature:rbac:start
        permission="manage_users",
        # @feature:rbac:end
        live=True,
    ),
    Policy(
        EndpointId.USER_DELETE,
        "DELETE",
        "/api/users/{id}",
        "user",
        status=204,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        # @feature:rbac:start
        permission="manage_users",
        # @feature:rbac:end
        live=True,
    ),
    # @feature:auth:end
    # @feature:rbac:start
    Policy(
        EndpointId.ROLE_LIST, "GET", "/api/roles", "roles", permission="manage_roles"
    ),
    Policy(
        EndpointId.ROLE_GET,
        "GET",
        "/api/roles/{id}",
        "roles",
        permission="manage_roles",
    ),
    Policy(
        EndpointId.ROLE_CREATE,
        "POST",
        "/api/roles",
        "roles",
        status=201,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        permission="manage_roles",
        live=True,
    ),
    Policy(
        EndpointId.ROLE_UPDATE,
        "PATCH",
        "/api/roles/{id}",
        "roles",
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        permission="manage_roles",
        live=True,
    ),
    Policy(
        EndpointId.ROLE_DELETE,
        "DELETE",
        "/api/roles/{id}",
        "roles",
        status=204,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        permission="manage_roles",
        live=True,
    ),
    Policy(
        EndpointId.ROLE_GRANTS,
        "POST",
        "/api/roles/{id}/permissions",
        "roles",
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        permission="manage_roles",
        live=True,
    ),
    Policy(
        EndpointId.PERMISSION_LIST,
        "GET",
        "/api/permissions",
        "permissions",
        permission="manage_permissions",
    ),
    Policy(
        EndpointId.PERMISSION_GET,
        "GET",
        "/api/permissions/{id}",
        "permissions",
        permission="manage_permissions",
    ),
    Policy(
        EndpointId.PERMISSION_CREATE,
        "POST",
        "/api/permissions",
        "permissions",
        status=201,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        permission="manage_permissions",
        live=True,
    ),
    Policy(
        EndpointId.PERMISSION_UPDATE,
        "PATCH",
        "/api/permissions/{id}",
        "permissions",
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        permission="manage_permissions",
        live=True,
    ),
    Policy(
        EndpointId.PERMISSION_DELETE,
        "DELETE",
        "/api/permissions/{id}",
        "permissions",
        status=204,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        permission="manage_permissions",
        live=True,
    ),
    # @feature:rbac:end
    # @feature:uploads:start
    Policy(
        EndpointId.UPLOAD_CREATE,
        "POST",
        "/api/upload",
        "upload",
        status=201,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        # @feature:rbac:start
        permission="manage_uploads",
        # @feature:rbac:end
    ),
    Policy(
        EndpointId.UPLOAD_GET,
        "GET",
        "/api/upload/{id}",
        "upload",
        # @feature:rbac:start
        permission="manage_uploads",
        # @feature:rbac:end
    ),
    # @feature:uploads:end
    # @feature:notifications:start
    Policy(
        EndpointId.NOTIFICATION_CREATE,
        "POST",
        "/api/notifications",
        "notifications",
        status=201,
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
        # @feature:rbac:start
        permission="manage_notifications",
        # @feature:rbac:end
    ),
    Policy(EndpointId.NOTIFICATION_LIST, "GET", "/api/notifications", "notifications"),
    Policy(
        EndpointId.NOTIFICATION_READ,
        "PATCH",
        "/api/notifications/{id}/read",
        "notifications",
        # @feature:audit:start
        audit="required",
        # @feature:audit:end
    ),
    Policy(
        EndpointId.NOTIFICATION_STREAM,
        "GET",
        "/api/notifications/stream",
        "notifications",
    ),
    # @feature:notifications:end
]
REGISTRY = MappingProxyType({policy.id: policy for policy in _policies})


class Override(BaseModel):
    model_config = ConfigDict(extra="forbid")
    audit: AuditMode | None = None
    cache: CacheMode | None = None
    rateLimit: RateGroup | None = None


def policies(settings: Settings) -> dict[EndpointId, Policy]:
    overrides = TypeAdapter(dict[EndpointId, Override]).validate_json(
        settings.endpoint_policies_json
    )
    result = dict(REGISTRY)
    for id, override in overrides.items():
        base = result[id]
        if (
            override.audit in {"required", "optional"}
            and base.audit_capability == "none"
        ):
            raise ValueError(f"{id} has no audit producer")
        if override.cache == "read" and base.cache != "read":
            raise ValueError(f"{id} has no cache adapter")
        result[id] = replace(
            base,
            audit=override.audit or base.audit,
            cache=override.cache or base.cache,
            rate=override.rateLimit or base.rate,
        )
    return result
