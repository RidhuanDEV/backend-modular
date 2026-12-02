"""Explicit model imports for Alembic metadata discovery."""

# isort: off
# @feature:auth:start
from app.modules.auth.models import RefreshFamily, RefreshToken
from app.modules.users.models import User

# @feature:auth:end
# @feature:notifications:start
from app.modules.notifications.models import Notification
from app.platform.jobs.models import NotificationCounter

# @feature:notifications:end
# @feature:email-worker:start
from app.platform.jobs.models import EmailJob

# @feature:email-worker:end
# @feature:rbac:start
from app.modules.permissions.models import Permission
from app.modules.roles.models import Role, RolePermission

# @feature:rbac:end
# @feature:uploads:start
from app.modules.uploads.models import StoredFile

# @feature:uploads:end
# @feature:audit:start
from app.platform.audit.models import ActivityLog

# @feature:audit:end
# @feature:redis:start
from app.platform.cache.models import CacheGeneration
# @feature:redis:end
# isort: on

__all__ = [
    # @feature:audit:start
    "ActivityLog",
    # @feature:audit:end
    # @feature:redis:start
    "CacheGeneration",
    # @feature:redis:end
    # @feature:email-worker:start
    "EmailJob",
    # @feature:email-worker:end
    # @feature:notifications:start
    "NotificationCounter",
    "Notification",
    # @feature:notifications:end
    # @feature:rbac:start
    "Permission",
    # @feature:rbac:end
    # @feature:auth:start
    "RefreshToken",
    "RefreshFamily",
    # @feature:auth:end
    # @feature:rbac:start
    "Role",
    "RolePermission",
    # @feature:rbac:end
    # @feature:uploads:start
    "StoredFile",
    # @feature:uploads:end
    # @feature:auth:start
    "User",
    # @feature:auth:end
]
