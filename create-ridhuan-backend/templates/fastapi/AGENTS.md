# AGENTS.md — Modular FastAPI Engineering Contract

## Codebase Map

Use `snake_case` for Python files, modules, functions, and variables. Use PascalCase for Pydantic DTOs, SQLAlchemy models, and classes. Match the names and boundaries in the nearest feature under `src/app/modules/`.

- **Register routes or change API policy**. `src/app/main.py` (`create_app`), `src/app/api/registry.py` (`EndpointId`, `Policy`, `policies`), and the feature's `router.py` and `schemas.py`.
- **Shape a response**. `src/app/api/schemas.py` (`DTO`, `Success`, `snapshot`) and the closest feature DTOs.
- **Apply request policy and handle errors**. `src/app/api/dependencies.py` (`context`), `src/app/core/context.py` (`Context`), `src/app/api/middleware.py` (`PolicyMiddleware`), and `src/app/core/errors.py` (`ApiError`).
- **Manage database sessions**. `src/app/database/engine.py`.
- **Reuse shared infrastructure**. Use `src/app/platform/rate_limit/service.py` (`Limiter`), `src/app/core/clock.py` for time, and `src/app/core/blocking.py` for blocking I/O.
<!-- @feature:redis:start -->
- **Reuse response caching**. `src/app/platform/cache/service.py` (`Cache`).
<!-- @feature:redis:end -->
<!-- @feature:auth:start -->
- **Validate input or write user data**. `src/app/core/inputs.py`, `src/app/modules/users/service.py`, and `src/app/modules/users/repository.py`.
<!-- @feature:auth:end -->
<!-- @feature:audit:start -->
- **Record audit events**. `src/app/platform/audit/service.py` (`record`).
<!-- @feature:audit:end -->
<!-- @feature:uploads:start -->
- **Reuse upload storage**. Look for `Storage` in `src/app/platform/storage/`.
<!-- @feature:uploads:end -->
<!-- @feature:email-worker:start -->
- **Work with the outbox worker**. `src/app/platform/jobs/worker.py` and `src/app/platform/mail/service.py` (`send_notification`).
<!-- @feature:email-worker:end -->
- **Add a module**. `src/app/cli/generate.py` (`generate_module`) shows how a feature registers its router, endpoint policy, and model. Check the generated project’s `backend-template.json` for enabled features.

This repository is a standalone, typed **FastAPI + Pydantic v2 + Async SQLAlchemy 2 + Alembic** backend supporting **PostgreSQL** and **MySQL** via `uv`. Every AI agent and contributor must follow these rules.

## Module workflow

1. Read the [developer guide](docs/GUIDEBOOK.md) and the nearest existing module. In a generated project, use `backend-template.json` to identify the selected database and features. Preserve the generated `.env`.
2. Follow `Policy` and `RequestContext` from router to service and repository. Reuse `DTO` and `Success` for the public response. Use `payment_history` for the Python module and `PaymentHistoryResponse` for its public DTO.
3. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project with its prerequisites. Keep generated routes offline until permissions, ownership checks and response fields have tests. Preview the diff before repeating a generator.
4. Review the endpoint contract and both migration histories in the source repo. Run the [verification steps](docs/GUIDEBOOK.md#verification) for the chosen provider. Report the commands, results, skipped checks and rollback path.

The rules below apply to features present in this checkout. For a reduced project, use the codebase map above and check the available commands before running the full-template examples.

## 1. Engineering Discipline & Bootstrap (`/shadow-monarch`, `/shadow-bootstrap`)

- **Strict Static Typing:** Keep `pyright` (`typeCheckingMode = "strict"`) and `ruff` clean across `src`, `tests`, and `scripts`. Never introduce `Any` or untyped dicts in domain/API code; validate external SDK values at `src/app/platform/` boundaries before passing them inward.
- **Architectural Boundaries:** Trace `Pydantic DTO -> router -> service -> repository -> SQLAlchemy model -> Alembic migration` before editing. Routers handle HTTP, Pydantic DTOs define explicit field allowlists, services own use cases and transaction boundaries, and repositories own queries.
- **Minimal Reversible Changes & Dead Code Hygiene:** Keep diffs surgical and remove unused imports, helpers, schemas, models, and dead code during every change.
- **Read-Only Git Default:** Never run unrequested `commit`, `push`, `merge`, `rebase`, `reset --hard`, or `clean -fd`.
- **Fail-Fast Startup Config:** Validate settings via `pydantic-settings` in `src/app/core/settings.py` at startup and reject placeholder secrets (case-insensitively) in production. Store all instants in UTC and format only at presentation boundaries.
- **Observability & Lifecycle:** Emit structured JSON logs with `X-Request-ID` propagation and recursive secret/PII/cookie redaction (zero `print()` in request paths). Keep `/health`, `/live`, and `/ready` separate and drain ASGI lifespan/workers cleanly on `SIGTERM`.
- **Honest Readiness Tiers:** Report status strictly as `IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE` with exact commands, exit codes, and `PASS | FAIL | NOT_RUN | BLOCKED | NOT_APPLICABLE` surfaces. Never infer DB or production readiness from service-free checks alone.

## 2. Security & Authentication (`/shadow-sec`, `/shadow-auth`)

- **OWASP ASVS 5.0 Baseline:** Use parameterized SQLAlchemy queries only (zero string-interpolated SQL). Enforce canonical path containment for local storage and magic-byte + MIME + size validation on uploads.
- **Browser & Docs Defenses:** Configure exact-origin CORS (fail-closed in production) and apply strict `Content-Security-Policy` + SRI on `/docs`.
- **JWT & Passwords:** Pin JWT signing algorithms in PyJWT and verify `token_use`. Hash passwords with Argon2id (`pwdlib[argon2]`) and preserve timing-safe verification for unknown accounts.
- **Refresh Sessions & Cookies:** Rotate opaque refresh tokens on every refresh, revoke the token family on replay/reuse, and enforce `REFRESH_TOKEN_IDLE_DAYS` and `REFRESH_TOKEN_ABSOLUTE_DAYS`. Set refresh cookies with `HttpOnly`, mandatory `Secure` in production, and `SameSite`, backed by the `X-Requested-With` CSRF guard.
- **RBAC & Rate Limiting:** Authorize against the grants in the database or the access cache of section 5, never against token claims, and enforce anti-privilege-escalation invariants. Rate-limit login by both IP and normalized account identifier; require shared Redis rate limiting across multiple replicas.

## 3. API & Contract Governance (`/shadow-api`)

- **Strict input:** Refuse unknown fields, unknown query parameters, wrong types, empty or blank names, repeated IDs and values over their limit. Never ignore or convert them silently. The limits are listed in [docs/API.md](docs/API.md#input-limits).
- **Authoritative OpenAPI Source:** Register every route and policy in `src/app/api/registry.py` backed by explicit Pydantic DTOs. Compile and verify the OpenAPI spec (`/docs/openapi.json`) via `uv run --locked backend openapi` and `uv run --locked python scripts/verify.py`.
- **Input & Output Contracts:** Reject unknown request fields (`extra="forbid"`), serialize via explicit Response DTOs (never raw SQLAlchemy ORM models, password hashes, or token hashes), and bound pagination (`limit <= 100`).
- **Errors, Docs Gating & Idempotency:** Return leak-free 5xx error envelopes, gate `/docs` and `/docs/specs/*` behind `DOCS_ENABLED=false` in production, and design retryable mutations for idempotent handling.

## 4. Database & Data Lifecycle (`/shadow-db`, `/shadow-data`)

- **Independent Provider Histories:** Keep PostgreSQL (`migrations/postgresql/versions/`) and MySQL (`migrations/mysql/versions/`) Alembic histories strictly separate. Never edit or rewrite released revisions, and never auto-migrate or seed during HTTP startup.
- **Lock-Safe Evolution:** Write future production migrations with `lock_timeout`, `CREATE INDEX CONCURRENTLY`, `NOT VALID` followed by `VALIDATE CONSTRAINT`, and Expand-Contract steps. Index foreign keys explicitly.
- **Session & Transaction Hygiene:** Bind one `AsyncSession` per request/task (never share across concurrent tasks) and commit before returning success. Write required audit logs in the same DB transaction as the mutation, and keep storage/SMTP/network I/O outside open DB transactions.
- **Seeding:** Keep `backend seed` idempotent and reject demo/placeholder admin passwords in production.

## 5. Cache, Jobs, Realtime & Email (`/shadow-cache`, `/shadow-concurrency`, `/shadow-realtime`, `/shadow-email`)

<!-- @feature:auth && redis:start -->
- **Access cache:** `src/app/platform/cache/access.py` keeps user status and role permissions for at most `ACCESS_CACHE_TTL_SECONDS` (60 seconds). Mark every endpoint that changes access, moves money or cannot be undone with `live=True`, so it always reads the database. Clear the cache through the request context, which clears after `commit()`, only after the commit. Never grant access from a failed read. Without Redis, checks go to the database.
<!-- @feature:auth && redis:end -->
- **Caching:** Key cached responses by route path (including `{id}` params), query string, principal/role scope, and version/generation. Re-check authorization on sensitive cache hits, apply security headers on cached responses, set finite TTLs, avoid global single-row lock contention on unrelated writes, and never run `KEYS *` or `FLUSHDB`.
- **Durable Email Outbox:** Enqueue email jobs inside the DB transaction and process via `uv run --locked backend worker` using `FOR UPDATE SKIP LOCKED` leases, full-jitter exponential backoff, bounded concurrency, and graceful `SIGTERM` draining.
- **SSE Streams:** Send `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`, enforce per-user and per-instance connection caps, check active auth/revocation mid-stream, never pass long-lived JWTs in URL query strings, use short query sessions (no open tx while streaming), and abort open streams cleanly on `SIGTERM`.
- **Email Safety:** Reject `\r`, `\n`, and `\0` in `From`, `To`, `Subject`, and notification titles. Enforce non-production sink/allowlist guards whenever `SMTP_ENABLED=true`, and never send SMTP synchronously inside a DB transaction.

## Python and FastAPI rules

Follow these in addition to the numbered sections.

- Keep Pyright in strict mode and free of `Any`, `cast` and `# type: ignore`.
- An `AsyncSession` serves one task. Work that several requests share opens its own session.
- Protect shared work with `asyncio.shield`, so one client that leaves does not cancel it for the others. Keep a reference to every task you create, or Python may collect it while it runs.
- Never call blocking code in an `async` function. Use `asyncio.to_thread` for files and hashing.
- Build request models on `DTO`, which forbids unknown fields. Use the types in `src/app/core/inputs.py` for emails, passwords and names.
- Pydantic turns `"true"` into `True`. Use `StrictBool` where the type matters.
- Call services through the request context. It commits, writes the audit entry and clears caches in the right order.
- Catch `Exception` only at a boundary, and never swallow `CancelledError`.
- Every route needs an entry in `src/app/api/registry.py`.

## 6. Operations & Containers (`/shadow-ops`)

- Run `Dockerfile` as a non-root `USER`, pin base images, and never bake secrets into `Dockerfile` `ENV` layers.
- Enforce `mem_limit`, `json-file` log rotation (`max-size`/`max-file`), and fail-closed `:?` credential interpolation in Compose manifests; never bind internal DB/Redis ports on `0.0.0.0` in production.
- Use disposable test databases and owned resource names/labels with `try/finally` teardown; never run global Docker prunes or blanket process kills.

## 7. Verification & Runtime Commands

```sh
# Service-free verification
uv run --locked ruff format --check src tests scripts   # Formatting check
uv run --locked ruff check .                            # Lint check
uv run --locked pyright                                 # Strict typecheck
uv run --locked backend openapi                         # Compile OpenAPI document
uv run --locked python scripts/verify.py                # Full service-free gate (ruff + pyright + unit + openapi)

# Database & runtime operations
uv run --locked backend check-migrations                # Verify migrations against selected real DB
TEST_DB_PROVIDER=postgresql TEST_DATABASE_URL=... uv run --locked pytest  # Full suite (disposable DB)
uv run --locked backend migrate                         # Apply released Alembic revisions explicitly
uv run --locked backend seed                            # Idempotent system seed
uv run --locked backend serve                           # Start HTTP API
uv run --locked backend worker                          # Run outbox email worker
uv run --locked backend cleanup --dry-run               # Preview orphan upload cleanup
```
