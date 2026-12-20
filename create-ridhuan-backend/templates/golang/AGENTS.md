# AGENTS.md — Modular Go Backend Engineering Contract

## Codebase Map

Use lowercase package names, descriptive `snake_case.go` filenames where needed, and `_test.go` for tests. Follow the closest package’s conventions and export identifiers that other packages use.

- **Trace HTTP startup and routing**. `cmd/api/main.go`, `internal/app/services.go` (`New`), `internal/httpapi/registry.go` (`Resolve`), and `internal/httpapi/registration.go` (`register`, `Server.enforce`).
- **Change a feature**. Follow `internal/<feature>/service.go` and its HTTP handlers.
- **Reuse validation or database helpers**. `internal/fault/fault.go` (`DB`, `UUID`, `Email`, `Name`) and `internal/db/connection.go` (`ConnectProvider`, `Connection.Transaction`).
- **Change SQL**. Edit the provider SQL under `internal/db/queries/` or `internal/db/mysql/queries/` and run `make sqlc`.
<!-- @feature:auth:start -->
- **Project user responses**. `internal/db/projection/projection.go`.
<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->
- **Check privilege boundaries**. `internal/role/privilege.go` (`PermissionsWithinActor`, `RoleWithinActor`).
<!-- @feature:rbac:end -->
<!-- @feature:audit:start -->
- **Record audit events**. `internal/audit/audit.go` (`Capture`, `Mutate`, `Writer.Read`).
<!-- @feature:audit:end -->
<!-- @feature:uploads:start -->
- **Reuse upload storage**. `internal/storage/storage.go` (`Storage`, `NewLocal`, `NewS3`).
<!-- @feature:uploads:end -->

Check `backend-template.json` in generated projects before using code owned by optional features.

This repository is a standalone, modular **Go 1.27 + Chi + Huma v2 + sqlc + Goose** backend supporting **PostgreSQL** and **MySQL**. Every AI agent and contributor must follow these rules.

## Module workflow

1. Read the [developer guide](docs/GUIDEBOOK.md) and the nearest existing module. In a generated project, use `backend-template.json` to identify the selected database and features. Preserve the generated `.env`.
2. Start with the operation registry and handler, then follow the use case into provider queries. Reuse `Server.enforce`, `fault.UUID` and `Connection.Transaction`. Keep package names lowercase and use a matching `_test.go` file for each behavior.
3. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project with its prerequisites. Keep generated routes offline until permissions, ownership checks and response fields have tests. Preview the diff before repeating a generator.
4. Review the endpoint contract and both migration histories in the source repo. Run the [verification steps](docs/GUIDEBOOK.md#verification) for the chosen provider. Report the commands, results, skipped checks and rollback path.

The rules below apply to features present in this checkout. For a reduced project, use the codebase map above and check the available commands before running the full-template examples.

## 1. Engineering Discipline & Bootstrap (`/shadow-monarch`, `/shadow-bootstrap`)

- **Strict Go Typing & Vet:** Keep `go vet ./...` and `gofmt` clean across `cmd/` and `internal/`. Model contracts with explicit structs and typed errors; avoid untyped `any` or unchecked type assertions outside narrow decoding boundaries.
- **Architectural Boundaries:** Trace `Huma operation & DTO (internal/httpapi) -> use case (internal/<feature>) -> sqlc query (internal/db/queries) -> Goose migration` before editing. `cmd/` and `internal/app/` wire concrete dependencies; domain packages stay transport-agnostic.
- **Minimal Reversible Changes & Dead Code Hygiene:** Keep diffs surgical and remove unused types, functions, imports, and dead code during every change.
- **Read-Only Git Default:** Never run unrequested `commit`, `push`, `merge`, `rebase`, `reset --hard`, or `clean -fd`.
- **Fail-Fast Startup Config:** Validate environment variables in `internal/config/` at startup and reject placeholder secrets (case-insensitively) in production. Store all instants in UTC and format only at presentation boundaries.
- **Observability & Lifecycle:** Emit structured JSON logs (`log/slog`) with `X-Request-ID` propagation and recursive secret/PII/cookie redaction (zero `fmt.Println` in request paths). Keep `/health`, `/live`, and `/ready` separate and drain HTTP/workers cleanly on `SIGTERM`.
- **Honest Readiness Tiers:** Report status strictly as `IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE` with exact commands, exit codes, and `PASS | FAIL | NOT_RUN | BLOCKED | NOT_APPLICABLE` surfaces. `go test ./...` skips DB/Redis integration tests unless `DATABASE_URL`/`REDIS_URL` are set; skipped tests are `NOT_RUN`, never passes.

## 2. Security & Authentication (`/shadow-sec`, `/shadow-auth`)

- **OWASP ASVS 5.0 Baseline:** Use parameterized `sqlc` queries only (zero string-interpolated SQL). Enforce canonical path containment for local storage and magic-byte + MIME + size validation on uploads.
- **Browser & Docs Defenses:** Configure exact-origin CORS (fail-closed in production) and apply strict `Content-Security-Policy` + SRI on `/docs`.
- **JWT & Passwords:** Pin JWT signing algorithms in `golang-jwt/jwt/v5` and verify `token_use`. Hash passwords with strong bcrypt/Argon2 parameters via `golang.org/x/crypto` and preserve timing-safe verification for unknown accounts.
- **Refresh Sessions & Cookies:** Rotate opaque refresh tokens on every refresh, revoke the token family on replay/reuse, and enforce `REFRESH_TOKEN_IDLE_DAYS` and `REFRESH_TOKEN_ABSOLUTE_DAYS`. Set refresh cookies with `HttpOnly`, mandatory `Secure` in production, and `SameSite`, backed by the `X-Requested-With` CSRF guard.
- **RBAC & Rate Limiting:** Authorize against the grants in the database or the access cache of section 5, never against token claims, and enforce anti-privilege-escalation invariants. Rate-limit login by both IP and normalized account identifier; require shared Redis rate limiting across multiple replicas.

## 3. API & Contract Governance (`/shadow-api`)

- **Strict input:** Refuse unknown fields, unknown query parameters, wrong types, empty or blank names, repeated IDs and values over their limit. Never ignore or convert them silently. The limits are listed in [docs/API.md](docs/API.md#input-limits).
- **Authoritative OpenAPI Source:** Register every endpoint and policy in `internal/httpapi/registry.go` with Huma v2 operations and typed transport DTOs in `internal/httpapi/` (served at `/docs/openapi.json` and verified by `parity_test.go` and `architecture_test.go`).
- **Input & Output Contracts:** Reject unknown request fields (`DisallowUnknownFields` / Huma strict schema), serialize via explicit Response DTOs (never raw DB rows, password hashes, or token hashes), and bound pagination (`limit <= 100`).
- **Errors, Docs Gating & Idempotency:** Return leak-free 5xx error envelopes, gate `/docs` and `/docs/specs/*` behind `DOCS_ENABLED=false` in production, and design retryable mutations for idempotent handling.

## 4. Database & Data Lifecycle (`/shadow-db`, `/shadow-data`)

- **Independent Provider Histories:** Keep PostgreSQL (`internal/db/migrations/`) and MySQL (`internal/db/mysql/migrations/`) Goose histories strictly separate. Never edit or rewrite released migrations, and never auto-migrate or seed during `cmd/api` startup.
- **Lock-Safe Evolution & Codegen:** Write future production migrations with `lock_timeout`, `CREATE INDEX CONCURRENTLY`, `NOT VALID` followed by `VALIDATE CONSTRAINT`, and Expand-Contract steps. Index foreign keys explicitly. Regenerate typed queries via `make sqlc` whenever `internal/db/queries/` changes.
- **Transaction Boundaries:** Commit required audit logs in the same SQL transaction as the business mutation. Keep local/S3 storage, SMTP, and external HTTP I/O outside open DB transactions.
- **Seeding:** Keep `cmd/seed` idempotent and reject demo/placeholder admin passwords in production.

## 5. Cache, Jobs, Realtime & Email (`/shadow-cache`, `/shadow-concurrency`, `/shadow-realtime`, `/shadow-email`)

<!-- @feature:auth && redis:start -->
- **Access cache:** `internal/cache/access.go` keeps user status and role permissions for at most `ACCESS_CACHE_TTL_SECONDS` (60 seconds). Mark every endpoint that changes access, moves money or cannot be undone with `Live: true`, so it always reads the database. Clear the cache through `Server.clearAccess`, only after the commit. Never grant access from a failed read. Without Redis, checks go to the database.
<!-- @feature:auth && redis:end -->
- **Caching:** Key cached responses by route path (including `{id}` params), query string, principal/role scope, and version/generation. Re-check authorization on sensitive cache hits, apply security headers on cached responses, set finite TTLs, avoid global single-row lock contention on unrelated writes, and never run `KEYS *` or `FLUSHDB`.
- **Durable Email Outbox:** Enqueue email jobs inside the DB transaction and process via `go run ./cmd/worker` using `FOR UPDATE SKIP LOCKED` leases, full-jitter exponential backoff, bounded concurrency, and graceful `SIGTERM` draining.
- **SSE Streams:** Send `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`, enforce per-user and per-instance connection caps, check active auth/revocation mid-stream, never pass long-lived JWTs in URL query strings, use short DB reads (no open tx while streaming), and cancel stream contexts cleanly on `SIGTERM`.
- **Email Safety:** Reject `\r`, `\n`, and `\0` in `From`, `To`, `Subject`, and notification titles. Enforce non-production sink/allowlist guards whenever `SMTP_ENABLED=true`, and never send SMTP synchronously inside a DB transaction.

## Go rules

Follow these in addition to the numbered sections.

- Handle every error where it happens. Wrap it with `%w`, and either return it or log it, not both.
- Pass `ctx` as the first argument to everything that does I/O. Use `context.WithoutCancel` only for work that must finish after the client leaves, such as a shared cache read, and give it its own timeout.
- Every goroutine needs an owner, a way to stop and a bounded number. Run `go test -race` on Linux after changing concurrent code.
- Never copy a struct that holds a mutex. Hold locks for memory access only, never during I/O.
- Write struct literals with field names. Positional values break silently when a field is added.
- Register routes only through `register`. It ties the handler to its registry entry, its access check and its OpenAPI operation.
- Put input limits in the huma tags: `maxLength`, `minItems`, `uniqueItems`, `enum`. huma reads an empty query value as missing, so `checkQuery` refuses it before the handler runs.
- Edit SQL in `queries/` and run `make sqlc`. Never edit generated files.
- A nil pointer inside an interface is not nil. Return a plain `nil`.

## 6. Operations & Containers (`/shadow-ops`)

- Run `Dockerfile` as a non-root `USER`, pin base images, and never bake secrets into `Dockerfile` `ENV` layers.
- Enforce `mem_limit`, `json-file` log rotation (`max-size`/`max-file`), and fail-closed `:?` credential interpolation in Compose manifests; never bind internal DB/Redis ports on `0.0.0.0` in production.
- Use disposable test databases and owned resource names/labels with `defer`/cleanup teardown; never run global Docker prunes or blanket process kills.

## 7. Verification & Runtime Commands

```sh
# Service-free verification & codegen
make format-check             # Verify gofmt across cmd/ and internal/
go vet ./...                  # Static analysis
go test ./...                 # Unit & contract suite (set DATABASE_URL/REDIS_URL for integration)
go test -race ./...           # Race detector check
make sqlc                     # Regenerate sqlc queries + DB telemetry instrumentation
make verify                   # Full service-free gate (gofmt + go vet + go test)

# Runtime operations
go run ./cmd/migrate          # Apply released Goose migrations explicitly
go run ./cmd/seed             # Idempotent system seed
go run ./cmd/api              # Start HTTP API
go run ./cmd/worker           # Run outbox email worker
go run ./cmd/cleanup-uploads --dry-run  # Preview orphan upload cleanup
```
