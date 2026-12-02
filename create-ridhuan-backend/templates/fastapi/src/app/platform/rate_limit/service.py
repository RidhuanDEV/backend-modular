import asyncio
import hashlib
import time
from dataclasses import dataclass

from app.api.registry import Policy, RateGroup
from app.core.errors import ApiError
from app.core.settings import Settings

# isort: off
# @feature:redis:start
import logging
from redis.asyncio import Redis
from redis.exceptions import RedisError
from app.platform.redis import execute
# @feature:redis:end
# isort: on

# @feature:redis:start
logger = logging.getLogger(__name__)
_LUA = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return tostring(n)"
# @feature:redis:end


@dataclass
class Bucket:
    count: int
    expires: float


class Limiter:
    def __init__(
        self,
        settings: Settings,
        # @feature:redis:start
        redis: Redis,
        # @feature:redis:end
    ) -> None:
        self.settings = settings
        # @feature:redis:start
        self.redis = redis
        # @feature:redis:end
        self.buckets: dict[str, Bucket] = {}
        self.lock = asyncio.Lock()
        self.quotas: dict[RateGroup, tuple[int, int]] = {
            # @feature:auth:start
            "auth": (settings.rate_limit_auth_max, settings.rate_limit_auth_window_ms),
            # @feature:auth:end
            "public": (
                settings.rate_limit_public_max,
                settings.rate_limit_public_window_ms,
            ),
            "internal": (
                settings.rate_limit_internal_max,
                settings.rate_limit_internal_window_ms,
            ),
        }

    async def check(self, policy: Policy, subject: str) -> None:
        """Count one request for `subject`: the user id for internal routes, else the client IP."""
        maximum, window_ms = self.quotas[policy.rate]
        # @feature:!redis:start
        namespace = "local"
        # @feature:!redis:end
        # @feature:redis:start
        namespace = self.settings.redis_namespace
        # @feature:redis:end
        key = f"{namespace}:rate:{policy.id}:{hashlib.sha256(subject.encode()).hexdigest()}"
        count: int | None = None
        # @feature:redis:start
        if self.settings.rate_limit_store == "redis":
            try:
                value = await execute(self.redis, "EVAL", _LUA, 1, key, window_ms)
                if not isinstance(value, str) or not value.isdecimal():
                    raise ApiError(503, "Rate limiter unavailable")
                count = int(value)
            except (RedisError, TimeoutError) as _error:
                # @feature:auth:start
                if policy.rate == "auth":
                    raise ApiError(503, "Rate limiter unavailable") from _error
                # @feature:auth:end
                # Degrade to per-instance limits rather than no limits at all.
                logger.warning(
                    "Rate limiter Redis unavailable; using per-instance memory limits",
                    extra={"endpoint_id": policy.id.value},
                )
        # @feature:redis:end
        if count is None:
            count = await self._take_memory(key, window_ms)
        if count > maximum:
            raise ApiError(429, "Too many requests")

    async def _take_memory(self, key: str, window_ms: int) -> int:
        async with self.lock:
            instant = time.monotonic()
            bucket = self.buckets.get(key)
            if bucket is None or bucket.expires <= instant:
                # Bound memory even under random IP traffic. Expired entries are removed first.
                if len(self.buckets) >= 10000:
                    self.buckets = {
                        k: v for k, v in self.buckets.items() if v.expires > instant
                    }
                    if len(self.buckets) >= 10000:
                        raise ApiError(503, "Rate limiter capacity reached")
                bucket = Bucket(0, instant + window_ms / 1000)
                self.buckets[key] = bucket
            bucket.count += 1
            return bucket.count
