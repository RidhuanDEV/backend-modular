# FastAPI developer guide

## Start

Follow the [setup instructions](../README.md) and the [codebase map](../AGENTS.md#codebase-map). In a CLI project, check `backend-template.json` for the database and enabled features. Keep its generated `.env` private. Use `GETTING-STARTED.md` for the selected run mode.

Use a disposable full project for this exercise. The access checks below require authentication and RBAC. In a minimal project, study the public health routes instead of exposing a private records API. Install development tools with `uv sync --locked --extra postgresql` or `uv sync --locked --extra mysql` for the chosen provider.

## PaymentHistory walkthrough

Use fictional labels such as “March invoice”. The goal is a read endpoint that shows only the signed-in user's rows. Keep amounts, bank details and credentials out of the exercise.

From the project root, run the generator once in a clean checkout.

```sh
uv run --locked backend generate-module payment_history
```

Inspect `src/app/modules/payment_history/`. The generator creates a model, repository, service, schema and router. It also registers `PaymentHistory` in `src/app/database/models.py`, mounts the router in `src/app/main.py` and adds `PAYMENT_HISTORY_LIST` in `src/app/api/registry.py`. Check the corresponding `payment_history.list` operation in `contracts/endpoints.json`. A second run with the same name must report an existing module and leave the files unchanged.

The generated list initially reads up to 100 rows without an owner filter. Keep it offline until you complete these steps.

1. Add a required `owner_id` to `PaymentHistory` in `models.py` using `Mapped[UUID]` and `mapped_column(Guid(), nullable=False, index=True)`. Keep it out of the response. Populate it from trusted identity when creating synthetic fixtures.
2. Replace the generated repository function with the following query. Add the UUID import alongside its existing SQLAlchemy imports.

```python
from uuid import UUID


async def list_items(session: AsyncSession, owner_id: UUID) -> list[PaymentHistory]:
    statement = (
        select(PaymentHistory)
        .where(PaymentHistory.owner_id == owner_id)
        .order_by(PaymentHistory.id)
        .limit(100)
    )
    return list(await session.scalars(statement))
```

3. In `list_responses`, call `await list_items(ctx.session, ctx.require_actor().id)`. Keep the explicit `PaymentHistoryResponse(id=row.id, name=row.name)` projection. Use the existing `RequestContext` dependency and `Success` envelope. If you add pagination, validate bounds and apply the same owner predicate to count queries.
4. The generated policy requires a login but has no named permission. Set `permission="read_payment_history"` on the policy, mirror the name in the contract and grant it only to the test role. Verify the live role check in `src/app/api/dependencies.py`. Never accept an owner ID from a query parameter.
5. Start from a disposable database migrated to its current head. Run `uv run --locked backend revision add_payment_history`. Review the new file under `migrations/postgresql/versions/` or `migrations/mysql/versions/` before running `uv run --locked backend migrate`. Generate and review the second provider's revision separately in the source repo. Check the UUID type, owner index and parent revision. Keep released revisions intact.

## Verification

```sh
uv run --locked python scripts/verify.py
uv run --locked backend check-migrations
uv run --locked backend openapi
```

The first command runs Ruff, Pyright, unit tests and OpenAPI generation. The second needs the migrated test database. Confirm one `GET /api/payment_history` operation. Test 401 without a session, 403 without the grant, and 200 for a permitted actor. Insert a row for each of two actors and verify each sees only their own ID and label. Include an empty account and more than 100 rows. Run the same assertions on both providers.

## Operations

Run `uv run --locked backend serve` only after the checks pass. Probe `/live` and `/ready` separately. Trace unexpected denials by request ID through the endpoint policy, role grants and owner predicate. Never log tokens or record contents. If rollout fails, return to the previous application version and leave the additive table in place. Repair schema defects in a new revision. Use a clean checkout to retry interrupted generation after reviewing the diff.
