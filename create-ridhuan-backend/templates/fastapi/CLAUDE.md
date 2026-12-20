# CLAUDE.md — FastAPI

Read the [engineering contract](AGENTS.md) before editing. Use its [codebase map](AGENTS.md#codebase-map) for names, entry points and reusable helpers. Follow the [module workflow](AGENTS.md#module-workflow) when extending a feature.

## Start

Use the [developer guide](docs/GUIDEBOOK.md) and [README](README.md) for setup. If `backend-template.json` exists, check its database and enabled features before choosing commands. Keep generated secrets private.

## Add a module

Follow `Policy` and `RequestContext` from router to service and repository. Reuse `DTO` and `Success` for the public response. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project. Confirm the required features exist before wiring a private route.

## Verification Commands

Use the [verification checklist](docs/GUIDEBOOK.md#verification) for the example. These commands cover the full source checkout. On a reduced project, run only applicable checks and report any gaps.

```sh
uv run --locked python scripts/verify.py   # ruff check + ruff format --check + pyright + unit tests + openapi
uv run --locked backend check-migrations   # requires disposable PostgreSQL or MySQL
TEST_DB_PROVIDER=postgresql TEST_DATABASE_URL=... uv run --locked pytest
```

## Top Non-Negotiables

- Keep `pyright` (strict) and `ruff` clean: zero `Any` in domain/API code; validate external SDK data at platform boundaries.
- Keep `src/app/api/registry.py` and Pydantic DTOs (`extra="forbid"`) as the single contract; never serialize raw ORM entities.
- Bind one `AsyncSession` per request/task (never share concurrently) and commit required audit in the same DB transaction as mutations.
- Keep storage/SMTP/network I/O outside open DB transactions and use short sessions for SSE streams.
- Never edit released Alembic revisions, auto-migrate/seed on startup, or run unrequested git mutations (`commit`/`push`/`reset`).
- Report readiness honestly (`IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE`) and tear down owned test fixtures in `finally`.

Before writing code, read the [Python and FastAPI rules](AGENTS.md#python-and-fastapi-rules).
