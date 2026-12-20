# @feature:redis && rbac:start
import asyncio
import os
from contextlib import AsyncExitStack
from uuid import UUID, uuid4

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import delete

from app.cli.seed import seed
from app.core.event_loop import run
from app.core.settings import Settings
from app.database.engine import create_database, sessions
from app.main import create_app
from app.modules.roles.models import Role, RolePermission
from app.modules.users.models import User
from app.platform.cache.access import AccessEntries, RoleGrants
from app.platform.redis import redis_client

pytestmark = pytest.mark.skipif(
    not os.getenv("TEST_DATABASE_URL") or not os.getenv("TEST_REDIS_URL"),
    reason="Real database and Redis required",
)


def settings(redis_url: str | None = None) -> Settings:
    provider = os.getenv("TEST_DB_PROVIDER", "postgresql")
    return Settings(
        jwt_secret=SecretStr("fixture-only-secret-000000000000000000"),
        db_provider="mysql" if provider == "mysql" else "postgresql",
        database_url=SecretStr(os.environ["TEST_DATABASE_URL"]),
        admin_email="admin@example.test",
        admin_password=SecretStr("Fixture-password-20261001"),
        rate_limit_auth_max=1000,
        cache_enabled=True,
        redis_url=SecretStr(redis_url or os.environ["TEST_REDIS_URL"]),
        redis_namespace=f"access-{uuid4().hex}",
    )


def test_access_changes_reach_other_instances() -> None:
    async def check() -> None:
        config = settings()
        await seed(config)
        async with AsyncExitStack() as stack:
            clients: list[httpx.AsyncClient] = []
            for _ in range(2):
                app = create_app(config)
                await stack.enter_async_context(app.router.lifespan_context(app))
                clients.append(
                    await stack.enter_async_context(
                        httpx.AsyncClient(
                            transport=httpx.ASGITransport(app=app),
                            base_url="http://fixture",
                        )
                    )
                )
            first, second = clients
            database = sessions(create_database(config))

            async def login(email: str, password: str) -> dict[str, str]:
                response = await first.post(
                    "/api/auth/login", json={"email": email, "password": password}
                )
                assert response.status_code == 200, response.text
                return {"Authorization": f"Bearer {response.json()['data']['token']}"}

            root = await login("admin@example.test", "Fixture-password-20261001")
            permissions = {
                item["name"]: item["id"]
                for item in (await first.get("/api/permissions", headers=root)).json()[
                    "data"
                ]
            }
            suffix = uuid4().hex[:8]
            role = (
                await first.post(
                    "/api/roles", headers=root, json={"name": f"access_{suffix}"}
                )
            ).json()["data"]["id"]

            async def assign(name: str) -> None:
                response = await first.post(
                    f"/api/roles/{role}/permissions",
                    headers=root,
                    json={"permissionIds": [permissions[name]]},
                )
                assert response.status_code == 200, response.text

            await assign("manage_roles")
            email = f"access-{suffix}@example.test"
            created = await first.post(
                "/api/users",
                headers=root,
                json={"email": email, "password": "Strong-pass-123", "roleId": role},
            )
            assert created.status_code == 201, created.text
            user = created.json()["data"]["id"]
            member = await login(email, "Strong-pass-123")

            async def roles(client: httpx.AsyncClient) -> int:
                return (await client.get("/api/roles", headers=member)).status_code

            try:
                assert await roles(second) == 200
                await assign("manage_permissions")
                assert await roles(second) == 403
                await assign("manage_roles")
                assert await roles(second) == 200

                # A change behind the API shows that reads are cached and live ones are not.
                async with database() as session:
                    await session.execute(
                        delete(RolePermission).where(
                            RolePermission.role_id == UUID(role)
                        )
                    )
                    await session.commit()
                assert await roles(second) == 200
                denied = await second.post(
                    "/api/roles", headers=member, json={"name": f"denied_{suffix}"}
                )
                assert denied.status_code == 403, denied.text
                me = await second.get("/api/auth/me", headers=member)
                assert me.json()["data"]["permissions"] == []

                removed = await first.delete(f"/api/users/{user}", headers=root)
                assert removed.status_code == 204
                assert await roles(second) == 401
            finally:
                async with database() as session:
                    await session.execute(delete(User).where(User.id == UUID(user)))
                    await session.execute(delete(Role).where(Role.id == UUID(role)))
                    await session.commit()

    run(check())


def test_access_entries_races_cancellation_and_outage() -> None:
    async def check() -> None:
        config = settings()
        database = sessions(create_database(config))
        granted = RoleGrants(permissions=frozenset({"manage_users"}))
        revoked = RoleGrants(permissions=frozenset())
        id = uuid4()
        source = {"value": granted}
        loads = 0
        entered, release = asyncio.Event(), asyncio.Event()
        release.set()

        async def load(_session: object, _id: UUID) -> RoleGrants:
            nonlocal loads
            loads += 1
            value = source["value"]
            entered.set()
            await release.wait()
            return value

        def instance(options: Settings) -> AccessEntries[RoleGrants]:
            return AccessEntries(
                options,
                redis_client(options),
                database,
                "role",
                RoleGrants,
                load,
                shared_marker=True,
            )

        first, second = instance(config), instance(config)

        # A read that began before a change must not restore access or be joined afterwards.
        release.clear()
        slow = asyncio.create_task(first.get(id))
        await asyncio.wait_for(entered.wait(), 5)
        await second.clear()
        source["value"] = revoked
        late = asyncio.create_task(first.get(id))
        await asyncio.sleep(0.05)
        release.set()
        assert await slow == granted
        assert await late == revoked
        assert await second.get(id) == revoked

        # One request leaving must not cancel the shared read for the others.
        await first.clear()
        loads = 0
        entered.clear()
        release.clear()
        callers = [asyncio.create_task(first.get(id)) for _ in range(20)]
        await asyncio.wait_for(entered.wait(), 5)
        callers[0].cancel()
        await asyncio.sleep(0)
        release.set()
        results = await asyncio.gather(*callers, return_exceptions=True)
        assert isinstance(results[0], asyncio.CancelledError)
        assert results[1:] == [revoked] * 19
        assert loads == 1

        down = instance(settings("redis://127.0.0.1:1"))
        source["value"] = granted
        assert await down.get(id) == granted
        source["value"] = revoked
        assert await down.get(id) == revoked
        await down.clear()

    run(asyncio.wait_for(check(), 30))


# @feature:redis && rbac:end
