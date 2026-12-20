# AGENTS.md — Modular .NET Backend Engineering Contract

## Codebase Map

Use PascalCase for types, filenames, and public members, an `I` prefix for interfaces, and the `Async` suffix for asynchronous methods. Keep `CancellationToken` flowing through async I/O. The paths below use the .NET project namespace.

- **Register endpoints and apply API policy**. `src/ModularBackend.Api/Program.cs`, `Endpoints/EndpointRegistry.cs` (`EndpointRegistry`, `EndpointAttribute`), and `Controllers/` in the API project.
- **Add a use case or a port**. `src/ModularBackend.Application/Abstractions.cs` defines ports. Place domain entities in `src/ModularBackend.Domain` and provider adapters in `src/ModularBackend.Infrastructure`.
- **Reuse API middleware**. The API project owns `Middleware/ErrorMiddleware.cs` and `Middleware/RateMiddleware.cs` (`EndpointLimiter`).
- **Change persistence or logging**. The infrastructure project owns `Persistence/` and `Observability/SafeLogging.cs`.
- **Reuse time contracts**. `src/ModularBackend.Application/TimeContracts.cs`.
<!-- @feature:auth:start -->
- **Work with users or refresh sessions**. Follow `BackendService` and `RefreshSessionPolicy` in the application project and `Endpoints/RefreshCookies.cs` in the API project.
<!-- @feature:auth:end -->
<!-- @feature:audit:start -->
- **Redact audit data**. Follow `AuditRedactor` in the application project.
<!-- @feature:audit:end -->
<!-- @feature:notifications:start -->
- **Work with notifications**. Follow `NotificationService` in the application project.
<!-- @feature:notifications:end -->
<!-- @feature:uploads:start -->
- **Work with uploads**. Follow `UploadService` in the application project and `Storage/ObjectStorage.cs` in the infrastructure project.
<!-- @feature:uploads:end -->
<!-- @feature:email-worker:start -->
- **Work with the email worker**. The infrastructure project owns `Jobs/EmailWorker.cs`.
<!-- @feature:email-worker:end -->

Check `backend-template.json` in generated projects before using code owned by optional features.

Authoritative engineering contract for this ASP.NET Core 10 / .NET 10 modular backend (PostgreSQL & MySQL). Read `README.md`, `docs/REFERENCE.md`, `docs/CONTRACTS.md`, and affected source before editing.

## Module workflow

1. Read the [developer guide](docs/GUIDEBOOK.md) and the nearest existing module. In a generated project, use `backend-template.json` to identify the selected database and features. Preserve the generated `.env`.
2. Trace the endpoint attribute, controller, application port and provider adapter. Reuse `EndpointRegistry` and pass `CancellationToken` through async calls. Match the project namespace. Use PascalCase file names and the Async suffix on asynchronous methods.
3. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project with its prerequisites. Keep generated routes offline until permissions, ownership checks and response fields have tests. Preview the diff before repeating a generator.
4. Review the endpoint contract and both migration histories in the source repo. Run the [verification steps](docs/GUIDEBOOK.md#verification) for the chosen provider. Report the commands, results, skipped checks and rollback path.

The rules below apply to features present in this checkout. For a reduced project, use the codebase map above and check the available commands before running the full-template examples.

## 1. Governance, Typing & Bootstrap (`/shadow-monarch`, `/shadow-bootstrap`)

- **Strict Compiler & Analyzer Rules:** Preserve `net10.0`, C# 14, `<Nullable>enable</Nullable>`, `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>`, `<AnalysisLevel>latest</AnalysisLevel>`, locked restore (`RestorePackagesWithLockFile=true`), Central Package Management (`Directory.Packages.props`), and `NuGetAuditMode=all`.
- **Forbidden Patterns:** Never use `dynamic`, untyped `Dictionary<string, object>` payloads, null-forgiving `!` workarounds, blocking async (`.Result`/`.Wait()`), or swallowed exceptions. Propagate `CancellationToken` through all I/O.
- **Clean Layer Boundaries:** `ModularBackend.Domain` has zero infrastructure/framework dependencies; `ModularBackend.Application` owns use cases and explicit ports; `ModularBackend.Infrastructure` implements EF Core, Redis, MailKit, AWS S3, and OTel ports using pinned official SDKs; `ModularBackend.Api` owns HTTP transport, DTOs, middleware, and DI only.
- **Fail-Fast Config & Probes:** Validate all bound options at startup and reject placeholder/weak secrets (`CHANGE_ME`, `change-me`, empty, short) case-insensitively in `Production`. Never auto-migrate or seed during HTTP startup. Keep `/live` (process), `/ready` (required DB + distributed quota store), and `/health` separate, with bounded graceful `SIGTERM` shutdown.
- **Structured Logging:** Emit structured JSON logs to stdout/stderr with `X-Request-ID` propagation and recursive redaction of `Authorization`, `Cookie`, passwords, tokens, secrets, and sensitive PII. Never log credentials or uploaded bytes.
- **Safe Git, Hygiene & Readiness:** Default to read-only Git; never run unrequested `commit`, `push`, `merge`, `rebase`, `reset --hard`, `clean -fd`, version bumps, or package publishing. Keep diffs minimal, remove dead code, and report readiness strictly as `IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE` with exact commands, exit codes, and untested surfaces (`PASS | FAIL | NOT_RUN | BLOCKED | NOT_APPLICABLE`).

## 2. Security & Authentication (`/shadow-sec`, `/shadow-auth`)

- **OWASP ASVS 5.0 Data & File Safety:** Use EF Core LINQ or parameterized SQL exclusively (zero SQL string interpolation). Enforce canonical path containment (`Path.GetFullPath` prefix check) on local uploads, magic-byte + MIME verification, and `Upload__MaxBytes` caps.
- **CORS & Docs Hardening:** Enforce exact-origin CORS (`Cors__Origins__*`) with explicit HTTP methods and headers, failing closed in `Production`. Serve `/docs` UI with strict `Content-Security-Policy` and Subresource Integrity (SRI) on external assets.
- **JWT & RBAC:** Pin allowed JWT signing algorithms (`HS256`) and validate `iss`, `aud`, `exp`, and `token_use`. Authorize protected endpoints against the grants in the database or the access cache of section 5, never against token claims, and enforce anti-privilege-escalation checks on role/permission mutations.
- **Refresh Sessions & Cookies:** Issue rotating opaque refresh tokens with family reuse detection that revokes the entire family outside the failed response rollback; enforce `RefreshToken__IdleDays` and `RefreshToken__AbsoluteDays` (`AbsoluteDays >= IdleDays`). When `RefreshCookie__Transport=cookie`, enforce `HttpOnly`, mandatory `Secure` in `Production`, configured `SameSite`, and require the `X-Requested-With` CSRF header on refresh/logout.
- **Abuse Controls:** Enforce timing-safe unknown-user login verification, password max-length / byte-limit DoS bounds before hashing, and per-IP + per-normalized-account login rate limiting (shared Redis limiter required when `Rate__InstanceCount > 1`).

## 3. API Contracts & OpenAPI (`/shadow-api`)

- **Strict input:** Refuse unknown fields, unknown query parameters, wrong types, empty or blank names, repeated IDs and values over their limit. Never ignore or convert them silently. The limits are listed in [docs/API.md](docs/API.md#input-limits).
- **Authoritative OpenAPI Source:** Controllers, typed request/response records, endpoint registry (`contracts/`), and `Microsoft.AspNetCore.OpenApi` + `Microsoft.Extensions.ApiDescription.Server` are the single source of truth. Build exports OpenAPI specs to `artifacts/openapi`; verify parity with `ModularBackend.ContractTests`.
- **Strict Serialization & Envelopes:** Reject unknown JSON request fields (`JsonUnmappedMemberHandling.Disallow`). Serialize explicit Response DTO records only — never raw EF entities or credential hashes. Enforce bounded pagination (`limit <= 100`) and leak-free 5xx error envelopes.
- **Docs Gating & Idempotency:** Gate `/docs`, `/docs/openapi.json`, and `/docs/specs/*` behind `Docs__Enabled=false` by default in `Production`. Design retryable write endpoints with idempotency keys or natural unique constraints.

## 4. Database, Migrations & Data Integrity (`/shadow-db`, `/shadow-data`)

- **Independent Provider Histories:** Maintain separate PostgreSQL (`Persistence/Migrations`) and MySQL (`Persistence/MySqlMigrations`, `MySqlBackendDbContext`) EF Core migration histories with zero SQLite fallback. Never edit released migrations; verify zero drift with `dotnet ef migrations has-pending-model-changes`.
- **Lock-Safe Schema Evolution:** Author future production migrations with lock-safe DDL (`SET lock_timeout`, PostgreSQL `CREATE INDEX CONCURRENTLY`, `NOT VALID` -> `VALIDATE CONSTRAINT`, Expand-Contract) and explicit indexes on foreign keys.
- **Transactions & Seeding:** Commit required audit entries in the same database transaction as the mutation with redacted snapshots. Never run SMTP, S3, or external network I/O inside an open DB transaction. Keep `tools/ModularBackend.Seeder` idempotent with normalized identifiers and reject placeholder bootstrap passwords in `Production`.

## 5. Cache, Jobs, Realtime & Email (`/shadow-cache`, `/shadow-concurrency`, `/shadow-realtime`, `/shadow-email`)

<!-- @feature:auth && redis:start -->
- **Access cache:** `AccessCache` keeps user status and role permissions for at most `Cache__AccessTtlSeconds` (60 seconds). Mark every endpoint that changes access, moves money or cannot be undone with `Live = true`, so it always reads the database. Clear the cache through the endpoint filter, which clears after every successful write, only after the commit. Never grant access from a failed read. Without Redis, checks go to the database.
<!-- @feature:auth && redis:end -->
- **Response Caching:** Key every cached response by route path (always including `{id}` / route parameters), canonical query string, authenticated principal/role scope, and cache version/generation. Re-check authorization and apply security headers on cache hits; enforce finite TTLs; never call `KEYS *` or `FLUSHDB`; avoid global lock contention on unrelated writes.
- **Durable Outbox Worker:** `tools/ModularBackend.Worker` processes email outbox jobs with at-least-once delivery, `FOR UPDATE SKIP LOCKED` lease claiming, renewable leases, full-jitter exponential backoff, bounded `Worker__Concurrency`, and graceful `SIGTERM` drain.
- **SSE Streams:** Emit `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`, enforce per-user and per-instance connection caps, verify active auth/revocation mid-stream, never pass JWTs in URL query strings, and abort open streams cleanly on `SIGTERM`.
- **Email Safety:** Reject `\r`, `\n`, and `\0` in all headers (`From`, `To`, `Subject`/notification title), enforce a non-production sink/allowlist guard (`Smtp__Allowlist`) when `Smtp__Enabled=true`, and keep SMTP strictly outside DB transactions.

## C# and .NET rules

Follow these in addition to the numbered sections.

- Keep nullable reference types on and warnings as errors. Do not silence them with `!` outside EF navigation properties.
- A `DbContext` belongs to one request and is not thread-safe. Shared or background work opens its own scope.
- Never block on async code with `.Result` or `.Wait()`. Pass the `CancellationToken` through every call.
- Do not inject a scoped service into a singleton.
- Keep `UnmappedMemberHandling.Disallow` on the JSON options. .NET drops unknown fields silently without it.
- Put limits on request records with attributes. `[MaxUtf8Bytes(72)]` measures passwords in bytes and `[UniqueItems]` refuses repeated IDs.
- Keep `BacklogPolicy.FailFast` and a time limit on Redis calls, so an outage falls back to the database at once.
- Every action needs an `[Endpoint]` attribute and an entry in `EndpointRegistry`.
- Return result records, never EF entities.

## 6. Operations, Containers & Verification (`/shadow-ops`)

- **Hardened Containers & Compose:** Keep non-root `USER` in `Dockerfile`, zero secrets in `Dockerfile` `ENV`, and pinned base image versions. Every Compose service (`compose.yaml`, `compose.mysql.yaml`) MUST set `mem_limit`, `json-file` log rotation (`max-size`/`max-file`), fail-closed `:?` required credentials, and localhost-only bindings for dev dependency ports.
- **Owned-Only Cleanup:** Tag/prefix test containers, databases, and temp fixtures with an owned identifier and tear down + verify absence in `finally`. Never run global Docker prunes or blanket process kills.

```sh
# Restore, build (exports OpenAPI to artifacts/openapi), format check, and vulnerability audit
dotnet restore --locked-mode
dotnet build -c Release --no-restore -warnaserror
dotnet tool restore --tool-manifest dotnet-tools.json && dotnet tool run csharpier check src tests tools
dotnet format --verify-no-changes --no-restore
dotnet list package --vulnerable --include-transitive

# Tests (unit + contract are service-free; integration requires real PostgreSQL/MySQL, Redis, S3)
dotnet test tests/ModularBackend.UnitTests -c Release --no-build
dotnet test tests/ModularBackend.ContractTests -c Release --no-build
dotnet test tests/ModularBackend.IntegrationTests -c Release --no-restore

# Explicit database & worker commands (Linux/macOS: replace pwsh -File scripts/run.ps1 with python3 scripts/run.py)
pwsh -File scripts/run.ps1 run --project tools/ModularBackend.Migrator
pwsh -File scripts/run.ps1 run --project tools/ModularBackend.Seeder
pwsh -File scripts/run.ps1 run --project tools/ModularBackend.Worker

# Add provider-specific EF migrations (never auto-migrate at API startup)
dotnet ef migrations add <Name> --output-dir Persistence/Migrations
dotnet ef migrations add <Name> --context MySqlBackendDbContext --output-dir Persistence/MySqlMigrations
```
