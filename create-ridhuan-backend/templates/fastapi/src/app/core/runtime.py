from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.api.registry import EndpointId, Policy
from app.core.blocking import BlockingPool
from app.core.settings import Settings
from app.platform.rate_limit.service import Limiter

# isort: off
# @feature:redis:start
from redis.asyncio import Redis
from app.platform.cache.service import Cache

# @feature:auth:start
from app.modules.users.access import AccessCache
# @feature:auth:end

# @feature:redis:end
# @feature:uploads:start
from app.platform.storage.service import Storage
# @feature:uploads:end
# isort: on


@dataclass(frozen=True)
class Runtime:
    settings: Settings
    engine: AsyncEngine
    sessions: async_sessionmaker[AsyncSession]
    # @feature:redis:start
    redis: Redis
    # @feature:redis:end
    policies: dict[EndpointId, Policy]
    limiter: Limiter
    # @feature:redis:start
    cache: Cache
    # @feature:auth:start
    access: AccessCache
    # @feature:auth:end
    # @feature:redis:end
    # @feature:uploads:start
    storage: Storage
    # @feature:uploads:end
    work: BlockingPool
