# AGENTS.md — Modular Spring Boot Engineering Contract

## Codebase Map

Find the package root containing `BackendApplication.java` under `src/main/java/`. Generated projects use the configured Java package. Use lowercase packages, PascalCase types with matching filenames, and lower camel case methods. Follow the nearest feature’s `Controller`, `Dto`, `Service`, `Repository`, and `Entity` types where applicable.

- **Register endpoints and check API policy**. Under the Java package root, use `platform/endpoint/` (`EndpointId`, `EndpointPolicy`, `EndpointRegistry`) and the feature controller. Follow the existing synchronization between `contracts/endpoints.json` and `src/main/resources/contracts/endpoints.json`.
- **Reuse response types**. `platform/http/Api.java` (`Success.of`, `Failure.of`).
- **Write data or change settings**. Follow the feature service and repository. Reuse `platform/jobs/Db.java` for JDBC operations. Read typed configuration in `config/Settings.java`.
<!-- @feature:auth:start -->
- **Check access**. `platform/security/Access.java` (`require`).
<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->
- **Check grants**. `platform/security/Access.java` (`within`, `grant`).
<!-- @feature:rbac:end -->
<!-- @feature:audit:start -->
- **Record audit events**. `platform/audit/AuditService.java` (`write`).
<!-- @feature:audit:end -->
<!-- @feature:uploads:start -->
- **Reuse upload storage**. `platform/storage/ObjectStorage.java`.
<!-- @feature:uploads:end -->
<!-- @feature:notifications:start -->
- **Work with notifications**. Under the Java package root, use `notifications/NotificationService.java`.
<!-- @feature:notifications:end -->
<!-- @feature:email-worker:start -->
- **Work with the email outbox**. `platform/mail/EmailJobs.java` (`claim`, `renew`, `finish`).
<!-- @feature:email-worker:end -->
- **Add a module**. `operations/OfflineCommands.java` and `src/main/resources/templates/module/` own the `generate-module` path. Check the generated `backend-template.json` for enabled features.

Authoritative engineering contract for this Java 25 / Spring Boot 4.1.1 modular backend (PostgreSQL & MySQL). Read `README.md`, `docs/ARCHITECTURE.md`, `docs/REFERENCE.md`, and `contracts/endpoints.json` before editing.

## Module workflow

1. Read the [developer guide](docs/GUIDEBOOK.md) and the nearest existing module. In a generated project, use `backend-template.json` to identify the selected database and features. Preserve the generated `.env`.
2. Start at `EndpointRegistry`, then inspect the controller, service and repository. Reuse `EndpointPolicy` and `Api.Success` for the contract. Resolve the configured package root before editing. Use lowercase packages and PascalCase classes.
3. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project with its prerequisites. Keep generated routes offline until permissions, ownership checks and response fields have tests. Preview the diff before repeating a generator.
4. Review the endpoint contract and both migration histories in the source repo. Run the [verification steps](docs/GUIDEBOOK.md#verification) for the chosen provider. Report the commands, results, skipped checks and rollback path.

The rules below apply to features present in this checkout. For a reduced project, use the codebase map above and check the available commands before running the full-template examples.

## 1. Governance, Typing & Bootstrap (`/shadow-monarch`, `/shadow-bootstrap`)

- **Strict Java 25 & Null-Safety Rules:** Build with JDK 25 and the checked-in Maven Wrapper (`./mvnw` / `.\mvnw.cmd`). Keep `-Xlint:unchecked,rawtypes`, `-Werror`, Error Prone, and NullAway in JSpecify mode (`OnlyNullMarked=true`, `JSpecifyMode=true`) enabled with zero raw generics, unchecked casts, or warning suppressions. Keep Spotless (`google-java-format`) clean.
- **Modular Package Boundaries:** Feature packages under the Java package root (`auth`, `users`, `roles`, `permissions`, `notifications`, `uploads`) own controllers, public Java `record` DTOs, transactional services, and repositories. `config`, `operations`, and `platform` own cross-cutting infrastructure. Keep `spring.jpa.open-in-view=false`.
- **Fail-Fast Config & Probes:** Validate startup settings fail-fast; reject placeholder (`change`, `replace`, `example` case-insensitively) or short secrets (`JWT_SECRET`, `ADMIN_PASSWORD` >= 12 chars) when `APP_ENV=production`. Never auto-migrate or seed during `--app.mode=http` startup. Keep `/live`, `/ready` (DB + required distributed quota store), and `/health` separate, with bounded graceful `SIGTERM` shutdown.
- **Structured Logging:** Emit structured JSON logs to stdout/stderr with `X-Request-ID` / MDC propagation and recursive redaction of `Authorization`, `Cookie`, passwords, tokens, secrets, and sensitive PII. Never log credentials or uploaded bytes.
- **Safe Git, Hygiene & Readiness:** Default to read-only Git; never run unrequested `commit`, `push`, `merge`, `rebase`, `reset --hard`, `clean -fd`, version bumps, or artifact publishing. Keep diffs minimal, remove dead code, and report readiness strictly as `IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE` with exact commands, exit codes, and untested surfaces (`PASS | FAIL | NOT_RUN | BLOCKED | NOT_APPLICABLE`).

## 2. Security & Authentication (`/shadow-sec`, `/shadow-auth`)

- **OWASP ASVS 5.0 Data & File Safety:** Use JPA repositories and parameterized JDBC queries exclusively (zero SQL string interpolation). Enforce canonical path containment (`Path.toRealPath` / normalized prefix check) on local uploads, Apache Tika magic-byte + MIME validation, and `UPLOAD_MAX_BYTES` limits.
- **CORS & Docs Hardening:** Enforce exact-origin CORS (`CORS_ORIGINS`) with explicit allowed methods and headers, failing closed in production. Serve `/docs` UI with strict `Content-Security-Policy` and Subresource Integrity (SRI) on external assets.
- **JWT & RBAC:** Pin allowed JWT signing algorithms (`HS256`) and validate `iss`, `aud`, `exp`, and `token_use`. Authorize protected endpoints against the grants in the database or the access cache of section 5, never against token claims, and enforce anti-privilege-escalation checks on role/permission mutations.
- **Refresh Sessions & Cookies:** Issue rotating opaque refresh tokens locked by token family; replay revokes the entire family in a committed transaction outside the failed response. Enforce `REFRESH_TOKEN_IDLE_DAYS` and `REFRESH_TOKEN_ABSOLUTE_DAYS` (`ABSOLUTE >= IDLE`). When `REFRESH_TOKEN_TRANSPORT=cookie`, enforce `HttpOnly`, mandatory `Secure` in production, configured `SameSite`, and require the `X-Requested-With` CSRF header on refresh/logout.
- **Abuse Controls:** Enforce timing-safe unknown-user login verification, password max-length / byte-limit DoS bounds before hashing, and per-IP + per-normalized-account login rate limiting (Redis store required when `APP_INSTANCE_COUNT > 1`).

## 3. API Contracts & OpenAPI (`/shadow-api`)

- **Strict input:** Refuse unknown fields, unknown query parameters, wrong types, empty or blank names, repeated IDs and values over their limit. Never ignore or convert them silently. The limits are listed in [docs/API.md](docs/API.md#input-limits).
- **Authoritative OpenAPI Source:** Controllers, public Java `record` DTOs, `EndpointRegistry` (verified against `contracts/endpoints.json` at startup), and SpringDoc (`springdoc-openapi-starter-webmvc-ui`) are authoritative, exposing `/docs`, `/docs/openapi.json`, and `/docs/specs/*`. Verify contract parity with `./mvnw -B test` (`CoreTest` / `SystemsTest`).
- **Strict Deserialization & Envelopes:** Reject unknown JSON properties on public request DTOs (`FAIL_ON_UNKNOWN_PROPERTIES`). Serialize explicit response `record` DTOs only — never raw JPA entities or credential hashes. Enforce bounded pagination (`limit <= 100`) and leak-free 5xx error envelopes.
- **Docs Gating & Idempotency:** Gate `/docs`, `/docs/openapi.json`, and `/docs/specs/*` behind `DOCS_ENABLED=false` by default in production. Design retryable write endpoints with idempotency keys or natural unique constraints.

## 4. Database, Migrations & Data Integrity (`/shadow-db`, `/shadow-data`)

- **Independent Flyway Histories:** Maintain separate Flyway migration histories under `src/main/resources/db/migration/postgresql` and `src/main/resources/db/migration/mysql` with zero SQLite fallback. Never edit released SQL migrations or break Flyway checksums.
- **Lock-Safe Schema Evolution:** Author future production migrations with lock-safe DDL (`SET lock_timeout`, PostgreSQL `CREATE INDEX CONCURRENTLY`, `NOT VALID` -> `VALIDATE CONSTRAINT`, Expand-Contract) and explicit indexes on foreign keys.
- **Transactions & Seeding:** Commit required audit entries on the same JPA-managed `DataSource` transaction as mutations (use a savepoint for optional audit fault isolation on PostgreSQL) with redacted snapshots. Never run SMTP, S3, or external network I/O inside retryable DB transactions. Keep `--app.mode=seed` idempotent with normalized identifiers and reject placeholder admin passwords in production.

## 5. Cache, Jobs, Realtime & Email (`/shadow-cache`, `/shadow-concurrency`, `/shadow-realtime`, `/shadow-email`)

<!-- @feature:auth && redis:start -->
- **Access cache:** `AccessCache` keeps user status and role permissions for at most `ACCESS_CACHE_TTL_SECONDS` (60 seconds). Mark every endpoint that changes access, moves money or cannot be undone with `"live": true`, so it always reads the database. Clear the cache through `Access.userChanged(id)` or `Access.rolesChanged()` inside the transaction, only after the commit. Never grant access from a failed read. Without Redis, checks go to the database.
<!-- @feature:auth && redis:end -->
- **Response Caching:** Key every cached response by route path (always including `{id}` / path variables), canonical query string, authenticated principal/role scope, and cache generation/version. Re-check authorization and apply security headers on cache hits; enforce finite TTLs; never call `KEYS *` or `FLUSHDB`; avoid global lock contention on unrelated writes.
- **Durable Outbox Worker:** `--app.mode=email-worker` drains SQL outbox rows with at-least-once delivery, `FOR UPDATE SKIP LOCKED` lease claiming, renewable leases, full-jitter exponential backoff, bounded `EMAIL_WORKER_CONCURRENCY`, and clean `SIGTERM` drain.
- **SSE Streams:** Emit `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`, enforce per-user and per-instance connection caps, check active auth/revocation mid-stream, never pass JWTs in URL query strings, and abort open streams cleanly on `SIGTERM`.
- **Email Safety:** Reject `\r`, `\n`, and `\0` in all headers (`From`, `To`, `Subject`/notification title), enforce a non-production sink/allowlist guard when `SMTP_ENABLED=true`, and keep SMTP strictly outside DB transactions.

## Java and Spring rules

Follow these in addition to the numbered sections.

- Keep JSpecify, NullAway and `-Werror` on. Mark what may be absent with `@Nullable` and check it.
- `@Transactional` works only when another bean calls the method. A call inside the same class skips it.
- Do work that depends on saved data after the commit, through `TransactionSynchronization`. Before the commit, another instance can still read the old rows.
- Keep `strictJson()` in `PlatformConfiguration`. Without it, Spring ignores unknown fields and turns numbers into text.
- Use `@JsonSetter(nulls = Nulls.FAIL)` on optional fields that must not be `null`.
- Limit every string with `@Size` and every list with `@UniqueElements` where repeats make no sense.
- `QueryParameters` refuses unknown query parameters. Declare each one with `@RequestParam`.
- Beans are shared by all threads. Keep them free of request state, and restore the interrupt flag after `InterruptedException`.
- Every handler needs `@EndpointPolicy` and an entry in both copies of `contracts/endpoints.json`.
- Return records, never JPA entities.

## 6. Operations, Containers & Verification (`/shadow-ops`)

- **Hardened Containers & Compose:** Keep non-root `USER` in `Dockerfile`, zero secrets in `Dockerfile` `ENV`, and pinned base image versions. Every Compose service (`compose.yaml`, `compose.mysql.yaml`) MUST set `mem_limit`, `json-file` log rotation (`max-size`/`max-file`), fail-closed `:?` required credentials, and localhost-only bindings for dev dependency ports.
- **Owned-Only Cleanup:** Label every test container with an owned identifier (`ridhuan.test.owner`) and remove + verify absence in `finally`. Never run global Docker prunes or blanket process kills.

```sh
# Package (compile + NullAway + -Werror) and Spotless format check (Windows: use .\mvnw.cmd)
./mvnw -B -Dmaven.test.skip=true package
./mvnw -B spotless:check

# Verification suites (CoreTest/StorageScopeTest/StreamConnectionTest are service-free; SchemaTest/SystemsTest use Docker)
./mvnw -B test
pwsh -File scripts/verify-stage.ps1        # add -SkipDocker for host-only checks
pwsh -File scripts/verify-dependencies.ps1

# Explicit operational modes (never auto-migrate or seed during HTTP startup)
java -jar target/app.jar --app.mode=initialize
java -jar target/app.jar --app.mode=migrate
java -jar target/app.jar --app.mode=seed
java -jar target/app.jar --app.mode=email-worker
```
