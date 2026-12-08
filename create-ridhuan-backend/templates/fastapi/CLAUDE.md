# CLAUDE.md — Modular FastAPI

Read [AGENTS.md](AGENTS.md) first; it defines the full engineering contract for this FastAPI + Pydantic v2 + Async SQLAlchemy 2 + Alembic backend.

Use the [codebase map](AGENTS.md#codebase-map) to find module naming conventions, entry points, and reusable helpers.

## Key Directories

- `src/app/main.py` — Composition root and ASGI lifespan management
- `src/app/api/` — Route policy registry (`registry.py`), dependencies, middleware, and response envelopes
- `src/app/modules/` — Feature routers, Pydantic DTOs, services, repositories, and SQLAlchemy models
- `src/app/core/`, `src/app/database/`, `src/app/platform/` — Settings, security, async engine, audit, Redis, storage, rate limit, and SMTP
- `src/app/cli/` — Explicit `backend` CLI (`serve`, `migrate`, `seed`, `worker`, `cleanup`, `openapi`, `check-migrations`)
- `migrations/`, `contracts/`, `tests/` — Separate PostgreSQL/MySQL Alembic histories, contracts, and unit/DB suites

## Verification Commands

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
