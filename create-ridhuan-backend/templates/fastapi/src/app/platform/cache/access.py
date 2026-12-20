# @feature:auth:start
import asyncio
import logging
import random
import time
from collections.abc import Awaitable, Callable
from uuid import UUID, uuid4

from pydantic import BaseModel, ValidationError
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.settings import Settings

logger = logging.getLogger(__name__)

READ_TIMEOUT = 0.2
CLEAR_TIMEOUT = 1.0
LOAD_TIMEOUT = 5.0
CLEAR_ATTEMPTS = 3
PAUSE = 1.0
# Markers outlive every entry written under an older marker.
MARKER_GRACE = 300

UNAVAILABLE = (RedisError, TimeoutError, OSError)


class ActiveUser(BaseModel):
    email: str
    # @feature:rbac:start
    role_id: UUID
    # @feature:rbac:end


# @feature:rbac:start
class RoleGrants(BaseModel):
    permissions: frozenset[str]


# @feature:rbac:end


class Entry[T: BaseModel](BaseModel):
    marker: str
    value: T


class AccessEntries[T: BaseModel]:
    """Caches access facts until they change.

    Every entry stores the marker that was current before its database read, and
    clear() replaces the marker. A slow request therefore cannot write old access back
    after an administrator's change. The lifetime only matters when clear() cannot
    reach Redis. A shared marker covers changes that can affect any entry.
    """

    def __init__(
        self,
        settings: Settings,
        redis: Redis,
        sessions: async_sessionmaker[AsyncSession],
        name: str,
        model: type[T],
        load: Callable[[AsyncSession, UUID], Awaitable[T | None]],
        *,
        shared_marker: bool = False,
    ) -> None:
        self._redis = redis
        self._sessions = sessions
        self._prefix = f"{settings.redis_namespace}:access:v1:{name}"
        self._enabled = settings.cache_enabled
        self._lifetime = settings.access_cache_ttl_seconds
        self._entry = Entry[model]
        self._load = load
        self._shared_marker = shared_marker
        # The dictionary also keeps the tasks alive; asyncio holds only weak references.
        self._loading: dict[str, asyncio.Task[T | None]] = {}
        self._paused_until = 0.0

    async def get(self, id: UUID) -> T | None:
        if not self._enabled or time.monotonic() < self._paused_until:
            return await self._read_database(id)
        try:
            async with asyncio.timeout(READ_TIMEOUT):
                marker, raw = await self._read(id)
        except UNAVAILABLE as error:
            # Never grant access from a failed read. Skip Redis briefly so an outage adds no delay.
            self._paused_until = time.monotonic() + PAUSE
            logger.warning(
                "Access cache unavailable; using database",
                extra={"error_type": type(error).__name__},
            )
            return await self._read_database(id)
        if raw is not None:
            try:
                entry = self._entry.model_validate_json(raw)
                if entry.marker == marker:
                    return entry.value
            except ValidationError:
                logger.warning("Access cache entry is damaged; using database")

        # The marker is part of the key, so nobody joins a read that began before a change.
        key = f"{id}:{marker}"
        task = self._loading.get(key)
        if task is None:
            task = asyncio.create_task(self._fill(key, id, marker))
            # Retrieve the error even if every waiting request has disconnected.
            task.add_done_callback(lambda done: done.cancelled() or done.exception())
            self._loading[key] = task
        # One request leaving must not cancel the read for the others.
        return await asyncio.shield(task)

    async def clear(self, id: UUID | None = None) -> None:
        """Call after the commit. The change is already saved, so this never raises."""
        if not self._enabled:
            return
        for attempt in range(1, CLEAR_ATTEMPTS + 1):
            try:
                async with asyncio.timeout(CLEAR_TIMEOUT):
                    await self._redis.set(
                        self._marker_key(id),
                        uuid4().hex,
                        ex=self._lifetime + MARKER_GRACE,
                    )
                return
            except UNAVAILABLE as error:
                logger.error(
                    "Access cache could not be cleared",
                    extra={
                        "attempt": attempt,
                        "stale_for_at_most": self._lifetime,
                        "error_type": type(error).__name__,
                    },
                )

    async def _read(self, id: UUID) -> tuple[str, str | None]:
        async with self._redis.pipeline(transaction=False) as pipe:
            pipe.get(self._marker_key(id))
            pipe.get(self._value_key(id))
            found: list[object] = await pipe.execute()
        marker, raw = found
        return (
            marker if isinstance(marker, str) else "",
            raw if isinstance(raw, str) else None,
        )

    async def _read_database(self, id: UUID) -> T | None:
        async with self._sessions() as session:
            return await self._load(session, id)

    async def _fill(self, key: str, id: UUID, marker: str) -> T | None:
        try:
            # Several requests share this read, so it uses its own session and deadline.
            async with asyncio.timeout(LOAD_TIMEOUT):
                value = await self._read_database(id)
            # Missing users are not cached: only a positive answer is worth repeating.
            if value is None:
                return None
            try:
                async with asyncio.timeout(READ_TIMEOUT):
                    await self._redis.set(
                        self._value_key(id),
                        self._entry(marker=marker, value=value).model_dump_json(),
                        ex=self._lifetime - random.randint(0, self._lifetime // 10),
                    )
            except UNAVAILABLE:
                logger.warning("Access cache write failed")
            return value
        finally:
            self._loading.pop(key, None)

    def _marker_key(self, id: UUID | None) -> str:
        return f"{self._prefix}:marker:{'all' if self._shared_marker else id}"

    def _value_key(self, id: UUID) -> str:
        return f"{self._prefix}:value:{id}"


# @feature:auth:end
