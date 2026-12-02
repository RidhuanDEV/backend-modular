import logging
import re
import time
from uuid import UUID, uuid4

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.registry import Policy
from app.core.errors import ApiError
from app.core.runtime import Runtime

# isort: off
# @feature:notifications:start
import asyncio

# @feature:notifications:end
# @feature:auth:start
from app.core.security import verify_access
from app.core.settings import Settings

# @feature:auth:end
# @feature:otel:start
from app.platform.telemetry import record_http, request_span
# @feature:otel:end
# isort: on

logger = logging.getLogger(__name__)


# @feature:auth:start
def token_subject(headers: list[tuple[bytes, bytes]], settings: Settings) -> str | None:
    """Verified JWT subject without a database query, so internal routes are limited per user."""
    for key, value in headers:
        if key.lower() == b"authorization":
            raw = value.decode("latin-1")
            if not raw.startswith("Bearer "):
                return None
            try:
                return str(verify_access(raw[7:], settings).sub)
            except ApiError:
                return None
    return None


# @feature:auth:end


class PolicyMiddleware:
    def __init__(self, app: ASGIApp, runtime: Runtime) -> None:
        self.app = app
        self.runtime = runtime
        self.routes: list[tuple[Policy, re.Pattern[str]]] = [
            (
                policy,
                re.compile(
                    "^"
                    + re.sub(
                        r"\{[^}]+\}",
                        "[^/]+",
                        re.escape(policy.path).replace(r"\{", "{").replace(r"\}", "}"),
                    )
                    + "$"
                ),
            )
            for policy in runtime.policies.values()
        ]

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        # @feature:!otel:start
        handler = self.dispatch
        # @feature:!otel:end
        # @feature:otel:start
        handler = self._dispatch_traced
        # @feature:otel:end
        await handler(scope, receive, send)

    # @feature:otel:start
    async def _dispatch_traced(
        self, scope: Scope, receive: Receive, send: Send
    ) -> None:
        operation_id = next(
            (
                policy.id.value
                for policy, pattern in self.routes
                if policy.method == scope["method"] and pattern.fullmatch(scope["path"])
            ),
            "unregistered",
        )
        status = 500
        started = time.monotonic()

        async def traced_send(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        with request_span(
            operation_id,
            {
                key.decode("latin-1").lower(): value.decode("latin-1")
                for key, value in scope.get("headers", [])
                if key.lower() in (b"traceparent", b"tracestate")
            },
        ) as span:
            try:
                await self.dispatch(scope, receive, traced_send)
            finally:
                span.set_attribute("http.response.status_code", status)
                record_http(operation_id, status, time.monotonic() - started)

    # @feature:otel:end

    async def dispatch(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = time.monotonic()
        headers = list(scope.get("headers", []))
        supplied = next(
            (
                value.decode("latin-1")
                for key, value in headers
                if key.lower() == b"x-request-id"
            ),
            "",
        )
        try:
            request_id = str(UUID(supplied))
        except ValueError:
            request_id = str(uuid4())
        scope["headers"] = [
            (key, value) for key, value in headers if key.lower() != b"x-request-id"
        ] + [(b"x-request-id", request_id.encode())]
        if not self.runtime.settings.docs_active and scope["path"].startswith("/docs"):
            await JSONResponse(
                {"success": False, "message": "Not found"},
                status_code=404,
                headers={"X-Request-ID": request_id},
            )(scope, receive, send)
            return
        policy = next(
            (
                policy
                for policy, pattern in self.routes
                if policy.method == scope["method"] and pattern.fullmatch(scope["path"])
            ),
            None,
        )
        try:
            if policy and policy.module != "system":
                client = scope.get("client")
                subject = client[0] if client else "unknown"
                # @feature:auth:start
                # Shared office or proxy IPs must not pool every user into one bucket.
                if policy.rate == "internal":
                    subject = token_subject(headers, self.runtime.settings) or subject
                # @feature:auth:end
                await self.runtime.limiter.check(policy, subject)
        except ApiError as error:
            logger.info(
                "HTTP response",
                extra={
                    "request_id": request_id,
                    "endpoint_id": policy.id.value if policy else "unregistered",
                    "method": scope["method"],
                    "status": error.status,
                    "duration_ms": round((time.monotonic() - started) * 1000, 2),
                },
            )
            await JSONResponse(
                {"success": False, "message": error.message},
                status_code=error.status,
                headers={"X-Request-ID": request_id},
            )(scope, receive, send)
            return

        # @feature:notifications:start
        response_started = False
        response_complete = False
        lifetime: asyncio.Timeout | None = None
        # @feature:notifications:end

        async def response_send(message: Message) -> None:
            # @feature:notifications:start
            nonlocal response_started, response_complete
            # @feature:notifications:end
            if message["type"] == "http.response.start":
                # @feature:notifications:start
                response_started = True
                if (
                    policy
                    and policy.id.value == "notification.stream"
                    and message["status"] == 200
                    and lifetime is not None
                ):
                    expiry: object = scope.get("state", {}).get("token_expiry")
                    remaining = (
                        max(0, expiry - time.time()) if isinstance(expiry, int) else 0
                    )
                    lifetime.reschedule(
                        asyncio.get_running_loop().time() + min(14 * 60, remaining)
                    )
                # @feature:notifications:end
                logger.info(
                    "HTTP response",
                    extra={
                        "request_id": request_id,
                        "endpoint_id": policy.id.value if policy else "unregistered",
                        "method": scope["method"],
                        "status": message["status"],
                        "duration_ms": round((time.monotonic() - started) * 1000, 2),
                    },
                )
                csp = (
                    b"default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                    b"style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                    b"img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'"
                    if scope["path"] == "/docs"
                    else b"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
                )
                message["headers"] = (
                    list(message.get("headers", []))
                    + [
                        (b"x-request-id", request_id.encode()),
                        (b"x-content-type-options", b"nosniff"),
                        (b"x-frame-options", b"DENY"),
                        (b"referrer-policy", b"no-referrer"),
                        (b"content-security-policy", csp),
                        (
                            b"permissions-policy",
                            b"geolocation=(), microphone=(), camera=()",
                        ),
                    ]
                    + (
                        [
                            (
                                b"strict-transport-security",
                                b"max-age=31536000; includeSubDomains",
                            )
                        ]
                        if self.runtime.settings.environment == "production"
                        else []
                    )
                )
            await send(message)
            # @feature:notifications:start
            if message["type"] == "http.response.body" and not message.get(
                "more_body", False
            ):
                response_complete = True
            # @feature:notifications:end

        received = 0
        # @feature:!uploads:start
        limit = 1048576
        # @feature:!uploads:end
        # @feature:uploads:start
        limit = (
            self.runtime.settings.upload_max_bytes + 65536
            if policy and policy.id.value == "upload.create"
            else 1048576
        )
        # @feature:uploads:end

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise ApiError(413, "Request body exceeds limit")
            return message

        # @feature:!notifications:start
        async def run_plain() -> None:
            await self.app(scope, limited_receive, response_send)

        runner = run_plain

        # @feature:!notifications:end
        # @feature:notifications:start
        async def run_stream_aware() -> None:
            nonlocal lifetime
            try:
                async with asyncio.timeout(None) as current:
                    lifetime = current
                    await self.app(scope, limited_receive, response_send)
            except TimeoutError:
                # Cancellation also interrupts a slow ASGI send and closes the generator.
                if policy is None or policy.id.value != "notification.stream":
                    raise
                if response_started and not response_complete:
                    # Complete the HTTP response after the cancelled generator unwinds.
                    # Keep this bounded too: an unread socket must not retain a task.
                    async with asyncio.timeout(1):
                        await send(
                            {
                                "type": "http.response.body",
                                "body": b"",
                                "more_body": False,
                            }
                        )

        runner = run_stream_aware
        # @feature:notifications:end
        await runner()
