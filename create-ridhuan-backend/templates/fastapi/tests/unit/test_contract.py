import asyncio
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

import httpx
import pytest
from pydantic import SecretStr, ValidationError

from app.api.registry import REGISTRY, EndpointId
from app.core.clock import in_zone
from app.core.errors import ApiError
from app.core.event_loop import run
from app.core.settings import Settings
from app.main import create_app

# isort: off
# @feature:notifications:start
import time
from starlette.types import Message, Receive, Scope, Send
from app.api.middleware import PolicyMiddleware
from app.core.runtime import Runtime
# @feature:notifications:end
# isort: on


def settings() -> Settings:
    return Settings(
        # @feature:auth:start
        jwt_secret=SecretStr("fixture-only-secret-000000000000000000"),
        # @feature:auth:end
    )


@pytest.mark.parametrize("provider", ["mysql", "postgresql"])
def test_provider_identifier_limits(
    provider: Literal["mysql", "postgresql"],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Isolate provider validation from the consumer's generated provider marker.
    monkeypatch.chdir(tmp_path)
    user_limit = 32 if provider == "mysql" else 63
    database_limit = 64 if provider == "mysql" else 63

    def configuration(user: int, database: int) -> Settings:
        return Settings(
            db_provider=provider,
            database_url=SecretStr(
                f"{provider}://{'u' * user}:fixture@localhost:5432/{'d' * database}"
            ),
            # @feature:auth:start
            jwt_secret=SecretStr("identifier_fixture_secret_0123456789abcdef"),
            # @feature:auth:end
        )

    configuration(user_limit, database_limit)
    with pytest.raises(ValidationError, match="username"):
        configuration(user_limit + 1, database_limit)
    with pytest.raises(ValidationError, match="database"):
        configuration(user_limit, database_limit + 1)


def test_registry_and_openapi() -> None:
    app = create_app(settings())
    document = app.openapi()
    ids = [
        operation["operationId"]
        for path in document["paths"].values()
        for operation in path.values()
    ]
    assert set(ids) == {id.value for id in EndpointId}
    assert len(ids) == len(REGISTRY)
    # @feature:auth && rbac && audit && redis && uploads && notifications:start
    inventory = json.loads(Path("contracts/endpoints.json").read_text(encoding="utf-8"))
    assert isinstance(inventory, list)
    assert inventory == [
        {
            "id": policy.id.value,
            "method": policy.method,
            "path": policy.path,
            "module": policy.module,
            "status": policy.status,
            "audit": policy.audit,
            "rateLimit": policy.rate,
            "cache": policy.cache,
            "permission": policy.permission,
            "authenticated": policy.authenticated,
        }
        for policy in REGISTRY.values()
    ]
    # @feature:auth && rbac && audit && redis && uploads && notifications:end
    # @feature:auth:start
    assert (
        document["paths"]["/api/auth/login"]["post"]["x-policy"]["rateLimit"] == "auth"
    )
    # @feature:auth:end
    # @feature:notifications && rbac:start
    assert (
        document["paths"]["/api/notifications"]["post"]["x-policy"]["permission"]
        == "manage_notifications"
    )
    # @feature:notifications && rbac:end


def test_configuration_rejects_unsafe_deployment() -> None:
    with pytest.raises(ValidationError):
        Settings(
            # @feature:auth:start
            jwt_secret=SecretStr("x" * 40),
            # @feature:auth:end
            environment="production",
            cors_origins="",
        )
    with pytest.raises(ValidationError):
        Settings(
            # @feature:auth:start
            jwt_secret=SecretStr("x" * 40),
            # @feature:auth:end
            app_instance_count=2,
        )
    with pytest.raises(ValueError):
        create_app(
            Settings(
                # @feature:auth:start
                jwt_secret=SecretStr("x" * 40),
                # @feature:auth:end
                endpoint_policies_json='{"unknown.route":{}}',
            )
        )
    with pytest.raises(ValueError):
        create_app(
            Settings(
                # @feature:auth:start
                jwt_secret=SecretStr("x" * 40),
                # @feature:auth:end
                endpoint_policies_json='{"live.get":{"audit":"required"}}',
            )
        )


def test_iana_zones_and_dst() -> None:
    instant = datetime(2026, 1, 1, tzinfo=UTC)
    assert [
        in_zone(instant, zone).hour
        for zone in ("Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura")
    ] == [7, 8, 9]
    assert (
        in_zone(instant, "America/New_York").utcoffset()
        != in_zone(datetime(2026, 7, 1, tzinfo=UTC), "America/New_York").utcoffset()
    )


def test_live_cors_validation_and_login_limiter() -> None:
    async def check() -> None:
        config = settings().model_copy(
            update={
                # @feature:auth:start
                "rate_limit_auth_max": 1,
                # @feature:auth:end
                "database_url": SecretStr(
                    f"{settings().db_provider}://backend:backend@127.0.0.1:1/unavailable"
                ),
            }
        )
        app = create_app(config)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://fixture"
            ) as client,
        ):
            assert (await client.get("/live")).status_code == 200
            assert (await client.get("/ready")).status_code == 503
            for origin, allowed in (
                ("http://localhost:5173", True),
                ("https://denied.example", False),
            ):
                response = await client.get("/live", headers={"Origin": origin})
                assert ("access-control-allow-origin" in response.headers) == allowed
            assert (await client.get("/live")).status_code == 200
            # @feature:auth:start
            assert (await client.post("/api/auth/login", json={})).status_code == 400
            limited = await client.post("/api/auth/login", json={})
            assert limited.status_code == 429
            assert limited.headers["x-content-type-options"] == "nosniff"
            assert limited.headers["x-frame-options"] == "DENY"
            assert limited.headers["x-request-id"]
            # @feature:auth:end

    run(check())


# @feature:notifications:start
def test_sse_expiry_completes_response_and_cancels_producer() -> None:
    async def check() -> None:
        app = create_app(settings())
        runtime: object = app.state.runtime
        assert isinstance(runtime, Runtime)
        sent: list[Message] = []
        producer_closed = False

        async def producer(scope: Scope, receive: Receive, send: Send) -> None:
            nonlocal producer_closed
            scope["state"] = {"token_expiry": int(time.time())}
            try:
                await send(
                    {"type": "http.response.start", "status": 200, "headers": []}
                )
                await asyncio.sleep(60)
            finally:
                producer_closed = True

        async def receive() -> Message:
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message: Message) -> None:
            sent.append(message)

        scope: Scope = {
            "type": "http",
            "method": "GET",
            "path": "/api/notifications/stream",
            "headers": [],
            "client": ("127.0.0.1", 1234),
        }
        async with app.router.lifespan_context(app):
            await PolicyMiddleware(producer, runtime)(scope, receive, send)
        assert producer_closed
        assert [message["type"] for message in sent] == [
            "http.response.start",
            "http.response.body",
        ]
        assert sent[-1]["body"] == b""
        assert sent[-1]["more_body"] is False

    run(check())


# @feature:notifications:end


# @feature:auth:start
def test_openapi_documents_refresh_cookie_transport() -> None:
    document = create_app(settings()).openapi()
    for path, status in (
        ("/api/auth/login", "200"),
        ("/api/auth/refresh", "200"),
        ("/api/auth/logout", "204"),
    ):
        operation = document["paths"][path]["post"]
        assert "REFRESH_TOKEN_TRANSPORT" in operation["description"]
        assert "Set-Cookie" in operation["responses"][status]["headers"]
        headers = [
            parameter
            for parameter in operation.get("parameters", [])
            if parameter["name"] == "X-Requested-With"
        ]
        if path == "/api/auth/login":
            assert headers == []
        else:
            assert headers[0]["in"] == "header"
            assert headers[0]["required"] is False
            assert {"400", "403"} <= operation["responses"].keys()


# @feature:auth:end


def test_swagger_ui_assets_are_pinned_with_integrity() -> None:
    from app.main import SWAGGER_UI_HTML

    assert "swagger-ui-dist@5." in SWAGGER_UI_HTML
    assert "swagger-ui-dist@5/" not in SWAGGER_UI_HTML
    for asset in ("swagger-ui.css", "swagger-ui-bundle.js"):
        line = next(line for line in SWAGGER_UI_HTML.splitlines() if asset in line)
        assert 'integrity="sha384-' in line
        assert 'crossorigin="anonymous"' in line


def test_openapi_documents_the_error_envelope_per_pipeline() -> None:
    document = create_app(settings()).openapi()
    assert "HTTPValidationError" not in document["components"]["schemas"]
    assert document["components"]["schemas"]["ErrorResponse"]["required"] == [
        "success",
        "message",
    ]

    def errors(path: str, method: str = "get") -> list[str]:
        return sorted(
            code
            for code in document["paths"][path][method]["responses"]
            if code >= "400"
        )

    for item in document["paths"].values():
        for operation in item.values():
            for code, response in operation["responses"].items():
                if code >= "400":
                    assert (
                        response["content"]["application/json"]["schema"]["$ref"]
                        == "#/components/schemas/ErrorResponse"
                    )
    assert errors("/ready") == ["500", "503"]
    assert errors("/live") == ["500"]
    # @feature:auth:start
    # @feature:!rbac:start
    expected_user_errors = ["400", "401", "429", "500", "503"]
    # @feature:!rbac:end
    # @feature:rbac:start
    expected_user_errors = ["400", "401", "403", "429", "500", "503"]
    # @feature:rbac:end
    assert errors("/api/users") == expected_user_errors
    assert "404" in errors("/api/users/{id}")
    assert "403" not in errors("/api/auth/login", "post")
    assert "401" in errors("/api/auth/login", "post")
    # @feature:auth:end


# @feature:auth:start
def test_endpoints_that_change_access_read_the_database() -> None:
    for id, policy in REGISTRY.items():
        changes = policy.method != "GET" and policy.module in {
            "user",
            "roles",
            "permissions",
        }
        assert policy.live == changes, id


# @feature:auth:end


def test_unmatched_requests_keep_the_envelope() -> None:
    app = create_app(settings())

    async def call(method: str, path: str) -> httpx.Response:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://fixture"
        ) as client:
            return await client.request(method, path)

    missing = asyncio.run(call("GET", "/api/missing"))
    assert missing.status_code == 404
    assert missing.json() == {"success": False, "message": "Not Found"}
    wrong = asyncio.run(call("DELETE", "/live"))
    assert wrong.status_code == 405
    assert wrong.json() == {"success": False, "message": "Method Not Allowed"}
    assert wrong.headers["allow"] == "GET"


def test_refused_requests_state_the_reason() -> None:
    app = create_app(settings())

    @app.post("/body-fixture")
    async def body(value: dict[str, str]) -> None:
        del value

    async def call() -> tuple[httpx.Response, httpx.Response]:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://fixture"
        ) as client:
            return (
                await client.post("/body-fixture", json={"value": "x" * 1_100_000}),
                await client.get("/unauthorized-fixture"),
            )

    @app.get("/unauthorized-fixture")
    async def unauthorized() -> None:
        raise ApiError(401, "Authentication required")

    large, refused = asyncio.run(call())
    assert large.status_code == 413
    assert large.json() == {"success": False, "message": "Request body exceeds limit"}
    assert refused.status_code == 401
    assert refused.headers["www-authenticate"] == "Bearer"


def test_unexpected_errors_keep_the_envelope(
    capsys: pytest.CaptureFixture[str],
) -> None:
    app = create_app(settings())

    @app.get("/boom-fixture")
    async def boom() -> None:
        raise RuntimeError("fixture failure")

    async def call() -> httpx.Response:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://fixture",
        ) as client:
            return await client.get(
                "/boom-fixture",
                headers={"X-Request-ID": "11111111-1111-4111-8111-111111111111"},
            )

    response = asyncio.run(call())
    assert response.status_code == 500
    assert response.json() == {"success": False, "message": "Internal server error"}
    entries = [
        json.loads(line)
        for line in capsys.readouterr().err.splitlines()
        if line.startswith("{")
    ]
    assert any(
        entry.get("level") == "ERROR"
        and entry.get("logger") == "app.main"
        and entry.get("message") == "Unhandled application error"
        and entry.get("request_id") == "11111111-1111-4111-8111-111111111111"
        and entry.get("error_type") == "RuntimeError"
        and str(entry.get("origin")).endswith(" boom")
        for entry in entries
    )


# @feature:auth:start
def test_access_token_requires_token_use_access() -> None:
    from datetime import timedelta
    from uuid import uuid4

    import jwt

    from app.core.clock import now
    from app.core.errors import ApiError
    from app.core.security import access_token, verify_access

    config = settings()
    user_id = uuid4()
    token = access_token(user_id, config)
    claims = verify_access(token, config)
    assert claims.sub == user_id
    assert claims.token_use == "access"

    instant = now()
    for extra in ({}, {"token_use": "refresh"}):
        bad = jwt.encode(
            {
                "sub": str(user_id),
                "iat": instant,
                "exp": instant + timedelta(minutes=15),
                "iss": config.jwt_issuer,
                "aud": config.jwt_audience,
                **extra,
            },
            config.jwt_secret.get_secret_value(),
            algorithm="HS256",
        )
        with pytest.raises(ApiError) as exc:
            verify_access(bad, config)
        assert exc.value.status == 401


def test_login_per_account_rate_limit_across_ips() -> None:
    async def check() -> None:
        config = settings().model_copy(
            update={
                "rate_limit_auth_max": 1,
                "database_url": SecretStr(
                    f"{settings().db_provider}://backend:backend@127.0.0.1:1/unavailable"
                ),
            }
        )
        app = create_app(config)
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app, client=("10.0.0.1", 1234)),
                base_url="http://fixture",
            ) as client1:
                first = await client1.post(
                    "/api/auth/login",
                    json={"email": "Target@Example.Test", "password": "secret"},
                )
            assert first.status_code == 503
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app, client=("10.0.0.2", 5678)),
                base_url="http://fixture",
            ) as client2:
                second = await client2.post(
                    "/api/auth/login",
                    json={"email": "target@example.test", "password": "secret"},
                )
            assert second.status_code == 429

    run(check())


# @feature:auth:end


def test_security_headers_and_production_settings_hardening() -> None:
    async def check() -> None:
        app = create_app(settings())
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://fixture"
            ) as client,
        ):
            live = await client.get("/live")
            assert (
                live.headers.get("content-security-policy")
                == "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
            )
            docs = await client.get("/docs")
            docs_csp = docs.headers.get("content-security-policy", "")
            assert "https://cdn.jsdelivr.net" in docs_csp

    run(check())

    async def check_disabled_docs() -> None:
        app = create_app(settings().model_copy(update={"docs_enabled": False}))
        request_id = "11111111-1111-4111-8111-111111111111"
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://fixture"
            ) as client,
        ):
            docs = await client.get("/docs", headers={"X-Request-ID": request_id})
            assert docs.status_code == 404
            assert docs.headers["x-request-id"] == request_id
            assert docs.headers["x-frame-options"] == "DENY"
            assert docs.headers["content-security-policy"].startswith(
                "default-src 'none'"
            )

    run(check_disabled_docs())
    # @feature:auth:start
    with pytest.raises(ValidationError):
        Settings(
            jwt_secret=SecretStr("replace_me_with_a_32_byte_secret_string"),
            environment="production",
            cors_origins="https://app.example.com",
        )
    with pytest.raises(ValidationError):
        Settings(
            jwt_secret=SecretStr("x" * 40),
            environment="production",
            cors_origins="https://app.example.com",
            refresh_cookie_secure=False,
        )
    # @feature:auth:end
    # @feature:uploads:start
    with pytest.raises(ValidationError):
        Settings(
            # @feature:auth:start
            jwt_secret=SecretStr("x" * 40),
            # @feature:auth:end
            upload_max_bytes=104857601,
        )
    # @feature:uploads:end
