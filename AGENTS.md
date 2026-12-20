# AGENTS.md — Backend Modular Engineering Contract

This repository (`backend-modular`) maintains the **`create-ridhuan-backend`** CLI, bundled template snapshots (`create-ridhuan-backend/templates/*`), and the 8 framework source repositories mounted as Git submodules (`express-typescript`, `nestjs`, `golang`, `dotnet`, `fastapi`, `springboot`, `laravel`, `rust`).

## 1. Repository Ownership & Sync Discipline (`/shadow-monarch`, `/shadow-bootstrap`)

1. **Submodule-First Source of Truth:** Always implement framework changes inside the owning submodule repository first, verify them there, and synchronize `create-ridhuan-backend/templates/*` via `npm --prefix create-ridhuan-backend run prepare:templates` (never hand-edit bundled template snapshots directly).
2. **Safe Collaborative Git Default:** Keep Git operations read-only unless explicitly authorized. Never run unrequested `commit`, `push`, `merge`, `rebase`, `reset --hard`, `clean -fd`, or npm version bumps / `npm publish`.
3. **Minimal Reversible Changes & Dead Code Hygiene:** Make the smallest surgical change required, match existing repository conventions, and remove dead code or stale artifacts left behind.
4. **Honest Evidence & Readiness Levels:** Report work strictly as `IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE` with exact commands, exit codes, and explicit untested surfaces (`PASS | FAIL | NOT_RUN | BLOCKED | NOT_APPLICABLE`). Never claim production readiness from compilation alone.
5. **Owned-Only Resource Teardown:** Every test container, temporary database, or generated fixture MUST use owned names/labels and `try/finally` cleanup. Never run global Docker prunes or blanket process kills.

## 2. Shared Cross-Stack Security & Architecture Invariants

Every change to the CLI or any of the 8 backend submodules MUST uphold these 12 engineering domains:

- **Security (`/shadow-sec`):** OWASP ASVS 5.0 structural defenses — parameterized SQL only (zero string interpolation), canonical path containment for local file storage, magic-byte + MIME validation on uploads, exact-origin CORS (fail-closed in production), `Content-Security-Policy` + SRI on docs UI, zero hardcoded secrets or personal workstation paths in tracked files, and reachability-first CVE triage without breaking downgrades.
- **Authentication & Authorization (`/shadow-auth`):** Pinned JWT algorithms + `token_use` validation, strong Argon2id/bcrypt/PBKDF2 hashing with timing-safe unknown-user login, rotating refresh tokens with family reuse revocation and `REFRESH_TOKEN_IDLE_DAYS` / `REFRESH_TOKEN_ABSOLUTE_DAYS`, `HttpOnly` + `Secure` (mandatory in production) + `SameSite` cookies with CSRF header (`X-Requested-With`), and server-side RBAC with anti-privilege-escalation invariants. Checks read the database or the access cache, never token claims.
- **API & Contract Governance (`/shadow-api`):** Maintain one authoritative OpenAPI source of truth per stack, reject unknown request fields and query parameters, serialize via explicit Response DTOs (never raw ORM entities or credential hashes), enforce bounded pagination (`limit <= 100`), return leak-free error envelopes on 5xx, and gate `/docs` + `/docs/specs/*` behind `DOCS_ENABLED=false` in production.
- **Database & Data Lifecycle (`/shadow-db`, `/shadow-data`):** Keep independent PostgreSQL and MySQL migration histories with zero SQLite fallback; never rewrite released migrations; write future schema upgrades using lock-safe DDL (`SET lock_timeout`, `CREATE INDEX CONCURRENTLY`, `NOT VALID` -> `VALIDATE CONSTRAINT`, Expand-Contract); commit required audit logs in the same DB transaction as mutations; keep storage/SMTP/network I/O outside open DB transactions; enforce idempotent system seeds and block demo/placeholder passwords in production.
- **Caching (`/shadow-cache`):** Key every cached response by route path (including `{id}` parameters), query string, authenticated principal/role scope, and version/generation; re-check authorization on sensitive cache hits; apply security headers on cache hits; avoid global single-row write locks on unrelated mutations; set finite TTLs; never use `KEYS *` or `FLUSHDB`.
- **Access cache:** User status and role permissions may be cached for at most 60 seconds, only with the `redis` feature. Clear them after the commit of every change. Endpoints marked live in the registry (changes to access, payments, refunds) always read the database. A failed read never grants access.
- **Strict input:** Every backend refuses the same invalid input. `create-ridhuan-backend/scripts/strict-validation.mjs` checks this against a running backend. Change the limits in all backends, all frontends and `docs/FRONTEND-CONTRACT.md` together.
- **Concurrency & Durable Jobs (`/shadow-concurrency`):** Engineer for at-least-once delivery + idempotent deduplication using transactional outbox rows, `FOR UPDATE SKIP LOCKED` lease claiming, full-jitter exponential backoff, bounded concurrency, and clean `SIGTERM` draining.
- **Realtime Streams (`/shadow-realtime`):** Emit `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform` on SSE endpoints, enforce both per-user and per-instance connection caps, check active auth/revocation mid-stream, never pass long-lived JWTs in URL query strings, and abort open SSE streams cleanly on `SIGTERM`.
- **Email Delivery (`/shadow-email`):** Reject `\r`, `\n`, and `\0` in all headers (`From`, `To`, `Subject`/notification title), enforce a non-production sink/allowlist guard when `SMTP_ENABLED=true`, and never send SMTP synchronously inside a DB transaction.
- **Bootstrap & Observability (`/shadow-bootstrap`):** Fail-fast startup configuration validation (rejecting placeholder secrets case-insensitively in production), structured JSON logging to stdout/stderr with `X-Request-ID` propagation and recursive secret/PII/cookie redaction, separate `/health`, `/live`, and `/ready` probes, and bounded graceful `SIGTERM` shutdown.
- **Operations & Containers (`/shadow-ops`):** Non-root `USER` in all Dockerfiles, zero secrets in `Dockerfile` `ENV` layers, pinned base image versions, fail-closed `:?` interpolation for required Compose credentials, `mem_limit` and `json-file` log rotation (`max-size`/`max-file`) on every Compose service, and no public `0.0.0.0` exposure of internal DB/Redis ports in production manifests.

## 3. Core Verification Commands

```sh
# Build and verify the CLI across eight stable templates on both databases
npm --prefix create-ridhuan-backend run build
npm --prefix create-ridhuan-backend test

# Re-sync bundled snapshots from committed submodules (use --allow-dirty for local verification only)
npm --prefix create-ridhuan-backend run prepare:templates

# Check backend formatting parity
npm --prefix create-ridhuan-backend run format:backends:check
```
