# AGENTS.md — Modular Laravel Engineering Contract

## Codebase Map

Use PascalCase PHP classes and matching filenames under the Composer namespace, camelCase methods, and the existing Laravel suffixes `Controller`, `Request`, `Service`, and `Resource`. For module scaffolding, use a PascalCase module name and follow the generated `snake_case` module ID.

- **Register or trace an endpoint**. `routes/web.php` delegates to `app/Support/Endpoint/EndpointRegistry.php` (`mount`, `verify`). Follow the feature’s controller, request validation, data objects, service, and resource under `app/Modules/`.
- **Reuse input, output, and config helpers**. `app/Support/Http/` owns `BackendRequest`, `Input`, `Api`, and `SecurityHeaders`. Read typed settings through `app/Support/Config/Settings.php`.
<!-- @feature:rbac:start -->
- **Check role and permission boundaries**. `app/Modules/Users/Policies/AccessPolicy.php` owns `permits`, `within`, and `guardSystemPermissionHolders`.
<!-- @feature:rbac:end -->
<!-- @feature:audit:start -->
- **Record audit events**. `app/Support/Audit/Audit.php` (`write`).
<!-- @feature:audit:end -->
<!-- @feature:uploads:start -->
- **Reuse upload storage**. `app/Infrastructure/Storage/ObjectStorage.php`.
<!-- @feature:uploads:end -->
<!-- @feature:email-worker:start -->
- **Work with the email outbox**. `app/Infrastructure/Outbox/Outbox.php` (`claim`, `renew`, `complete`).
<!-- @feature:email-worker:end -->
- **Add a module**. `app/Console/Commands/MakeBackendModule.php` and `stubs/` produce the feature’s `endpoints.php` and provider migration drafts. Check the generated `backend-template.json` for enabled features.

Authoritative engineering contract for this PHP 8.5 / Laravel 13 modular backend (PostgreSQL & MySQL). Read `README.md`, `docs/ARCHITECTURE.md`, `docs/REFERENCE.md`, and `contracts/endpoints.json` before editing.

## Module workflow

1. Read the [developer guide](docs/GUIDEBOOK.md) and the nearest existing module. In a generated project, use `backend-template.json` to identify the selected database and features. Preserve the generated `.env`.
2. Follow `EndpointRegistry` through the request, controller, service and resource. Reuse `BackendRequest`, `Input` and `Api`. Use `PaymentHistory` for the module, `payment_history` for the module ID and camelCase methods.
3. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project with its prerequisites. Keep generated routes offline until permissions, ownership checks and response fields have tests. Preview the diff before repeating a generator.
4. Review the endpoint contract and both migration histories in the source repo. Run the [verification steps](docs/GUIDEBOOK.md#verification) for the chosen provider. Report the commands, results, skipped checks and rollback path.

The rules below apply to features present in this checkout. For a reduced project, use the codebase map above and check the available commands before running the full-template examples.

## 1. Governance, Typing & Bootstrap (`/shadow-monarch`, `/shadow-bootstrap`)

- **Strict PHP 8.5 & Static Analysis Rules:** Declare `declare(strict_types=1);` in every PHP file with explicit parameter, property, and return types. Narrow framework `mixed` values at boundaries, keep DTOs `readonly`, and pass Larastan/PHPStan at `level: max` (`phpstan.neon`) with zero baseline files or global suppressions. Keep Prettier PHP formatting clean (`npm run format:check`).
- **Native Modular Boundaries:** `app/Modules/` (`Auth`, `Users`, `Roles`, `Permissions`, `Notifications`, `Uploads`, `System`) owns FormRequests, readonly DTOs, services, Eloquent models, Policies/Gates, and API Resources; `app/Infrastructure/` owns storage/messaging/OTel adapters; `app/Support/` owns shared contracts, security headers, logging redaction, and endpoint registry; `app/Console/` owns explicit Artisan commands.
- **Fail-Fast Config & Probes:** Validate startup settings via `php artisan backend:validate-config` and runtime guards; require distinct `APP_KEY` and `JWT_SECRET` and reject empty/placeholder secrets case-insensitively when `APP_ENV=production`. Never auto-migrate or seed on HTTP startup. Keep `/live`, `/ready` (DB + required distributed quota store), and `/health` separate, with clean `SIGTERM` handling across PHP-FPM and worker processes.
- **Structured Logging:** Emit structured JSON logs to stderr/stdout with `X-Request-ID` propagation and recursive redaction (`RedactSensitiveProcessor`) of `Authorization`, `Cookie`, passwords, tokens, secrets, and sensitive PII. Never log credentials or uploaded bytes.
- **Safe Git, Hygiene & Readiness:** Default to read-only Git; never run unrequested `commit`, `push`, `merge`, `rebase`, `reset --hard`, `clean -fd`, version bumps, or package publishing. Keep diffs minimal, remove dead code, and report readiness strictly as `IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE` with exact commands, exit codes, and untested surfaces (`PASS | FAIL | NOT_RUN | BLOCKED | NOT_APPLICABLE`).

## 2. Security & Authentication (`/shadow-sec`, `/shadow-auth`)

- **OWASP ASVS 5.0 Data & File Safety:** Use Eloquent / query builder parameter bindings exclusively (zero raw SQL string interpolation). Keep `public/` private-safe (never store private uploads in `public/`), enforce canonical path containment on local storage, validate magic bytes (`ext-fileinfo`) + allowed MIME types, and enforce `UPLOAD_MAX_BYTES`.
- **CORS & Docs Hardening:** Enforce exact-origin CORS (`CORS_ORIGINS`) with explicit allowed methods and headers, failing closed when empty in production. Serve `/docs` UI with strict `Content-Security-Policy` and Subresource Integrity (SRI) on external assets.
- **JWT & RBAC:** Pin allowed JWT algorithms (`HS256` via `firebase/php-jwt`) and validate `iss`, `aud`, `exp`, and `token_use`. Authorize protected routes against the grants in the database or the access cache of section 5, never against token claims, and enforce anti-privilege-escalation checks on role/permission mutations.
- **Refresh Sessions & Cookies:** Issue rotating opaque refresh tokens with family-locked reuse revocation committed outside the failed response; enforce `REFRESH_TOKEN_IDLE_DAYS` and `REFRESH_TOKEN_ABSOLUTE_DAYS` (`ABSOLUTE >= IDLE`). When `REFRESH_TOKEN_TRANSPORT=cookie`, enforce `HttpOnly`, mandatory `Secure` in production, configured `SameSite`, and require the `X-Requested-With` CSRF header on refresh/logout.
- **Abuse Controls:** Enforce timing-safe unknown-user login verification, password max-length / byte-limit DoS bounds before bcrypt hashing, and per-IP + per-normalized-account login rate limiting (shared Redis store required when `APP_INSTANCE_COUNT > 1`).

## 3. API Contracts & OpenAPI (`/shadow-api`)

- **Strict input:** Refuse unknown fields, unknown query parameters, wrong types, empty or blank names, repeated IDs and values over their limit. Never ignore or convert them silently. The limits are listed in [docs/API.md](docs/API.md#input-limits).
- **Authoritative OpenAPI Source:** Registry-backed routes (`routes/`), FormRequests, API Resources, `contracts/endpoints.json`, and Scramble (`dedoc/scramble`) are authoritative. Verify and export specs via `composer build` (`php artisan backend:verify-contract` + `php artisan backend:openapi-export`), serving `/docs`, `/docs/openapi.json`, and `/docs/specs/*`.
- **Strict Input & Serialization:** Reject unknown request fields on FormRequests. Serialize strictly allowlisted API Resources / readonly DTOs — never raw Eloquent models or credential hashes. Enforce bounded pagination (`limit <= 100`) and leak-free 5xx error envelopes (`APP_DEBUG=false`).
- **Docs Gating & Idempotency:** Gate `/docs`, `/docs/openapi.json`, and `/docs/specs/*` behind `DOCS_ENABLED=false` by default in production. Design retryable write endpoints with idempotency keys or natural unique constraints.

## 4. Database, Migrations & Data Integrity (`/shadow-db`, `/shadow-data`)

- **Independent Provider Histories:** Maintain separate native migration histories under `database/migrations/postgresql` and `database/migrations/mysql` with zero SQLite fallback. Never edit released migrations; apply schema upgrades explicitly via `php artisan backend:migrate --force`.
- **Lock-Safe Schema Evolution:** Author future production migrations with lock-safe DDL (`SET lock_timeout`, PostgreSQL `CREATE INDEX CONCURRENTLY`, `NOT VALID` -> `VALIDATE CONSTRAINT`, Expand-Contract) and explicit indexes on foreign keys.
- **Transactions & Seeding:** Commit required audit logs in the same DB transaction as mutations (use savepoints for optional audit fault isolation on PostgreSQL) with redacted snapshots. Never run SMTP, S3, or external network I/O inside an open DB transaction. Keep `php artisan backend:seed` idempotent with normalized identifiers and reject placeholder/empty admin passwords in production.

## 5. Cache, Jobs, Realtime & Email (`/shadow-cache`, `/shadow-concurrency`, `/shadow-realtime`, `/shadow-email`)

<!-- @feature:auth && redis:start -->
- **Access cache:** `app/Infrastructure/Cache/AccessCache.php` keeps user status and role permissions for at most `ACCESS_CACHE_TTL_SECONDS` (60 seconds). Mark every endpoint that changes access, moves money or cannot be undone with `live: true`, so it always reads the database. Clear the cache through `clearUser($id)` or `clearRoles()` inside the transaction, only after the commit. Never grant access from a failed read. Without Redis, checks go to the database.
<!-- @feature:auth && redis:end -->
- **Response Caching:** Key every cached response by route path (always including `{id}` / route parameters), canonical query string, authenticated principal/role scope, and version/generation. Re-check authorization and apply security headers (`SecurityHeaders`) on cache hits; enforce finite TTLs; never call `KEYS *` or `FLUSHDB`; avoid global lock contention on unrelated writes.
- **Durable Outbox Worker:** `php artisan notifications:work` drains SQL outbox rows with at-least-once delivery, `FOR UPDATE SKIP LOCKED` lease claiming, child-process lease renewal, full-jitter exponential backoff, bounded `WORKER_CONCURRENCY`, and clean `SIGTERM` drain.
- **SSE Streams:** Emit `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`, enforce per-user and `SSE_MAX_CONNECTIONS_PER_INSTANCE` caps (bounded below `FPM_MAX_CHILDREN`), check active auth/revocation mid-stream, never pass JWTs in URL query strings, and abort cleanly on `SIGTERM`.
- **Email Safety:** Reject `\r`, `\n`, and `\0` in all headers (`From`, `To`, `Subject`/notification title), enforce a non-production sink/allowlist guard when `SMTP_ENABLED=true`, and keep SMTP strictly outside DB transactions.

## PHP and Laravel rules

Follow these in addition to the numbered sections.

- Start every file with `declare(strict_types=1)` and keep PHPStan at its highest level without ignores.
- Validate in a `BackendRequest`. It refuses unknown fields and broken JSON, which Laravel otherwise drops or reads as empty.
- Write `filled` after `sometimes`. Laravel skips every other rule for an empty string, so `?page=` would reach the code unchecked.
- Pass data on as `readonly` objects, not as arrays from the request.
- Run work that depends on saved data in `DB::afterCommit`.
- PHP workers share no memory. Put anything that workers must agree on in Redis, the database or the file cache.
- Use `Actor::user()` for access checks only. It may hold cached facts, so read other columns through `Actor::fresh()`.
- Keep `Model::preventLazyLoading` on and load relations explicitly.
- Every route comes from `EndpointRegistry`. Do not add one to `routes/`.
- Return resources, never models.

## 6. Operations, Containers & Verification (`/shadow-ops`)

- **Hardened Containers & Compose:** Keep non-root `USER` in `Dockerfile`, zero secrets in `Dockerfile` `ENV`, and pinned base image versions. Every Compose service (`compose.yaml`, `compose.mysql.yaml`) MUST set `mem_limit`, `json-file` log rotation (`max-size`/`max-file`), fail-closed `:?` required credentials, and localhost-only bindings for dev dependency ports.
- **Owned-Only Cleanup:** Prefix/label every test container, network, volume, and temp directory with an owned identifier and tear down + verify absence in `finally`. Never run global Docker prunes or blanket process kills.

```sh
# Build (autoload + contract verify + OpenAPI export), static analysis, format, audit, and tests
composer build
composer analyse
npm ci --ignore-scripts && npm run format:check
composer validate && composer audit
php vendor/bin/phpunit
node scripts/verify.mjs --stage native       # --stage integration for real DB/Redis/S3 checks

# Explicit database, config, cleanup, and worker commands (never auto-migrate/seed at HTTP startup)
php artisan backend:migrate --force
php artisan backend:seed
php artisan backend:validate-config
php artisan notifications:work
php artisan backend:cleanup
```
