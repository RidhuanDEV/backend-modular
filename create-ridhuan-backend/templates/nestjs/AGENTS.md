# AGENTS.md — Modular NestJS Engineering Contract

## Codebase Map

Use NestJS file suffixes such as `.module.ts`, `.controller.ts`, `.service.ts`, and `.dto.ts`. Use plural feature folders and a `dto/` folder within a feature. Name functions and members in camelCase and classes in PascalCase.

- **Register an endpoint or apply policy**. `src/main.ts` (`createApp`), `src/common/endpoint/endpoint.registry.ts` (`Endpoint`, `EndpointPolicyService`), and `src/common/endpoint/registry-verifier.ts`.
- **Validate pagination or shape responses**. Reuse `PageQueryDto` and `fieldsAllowed` from `src/common/dto/pagination.dto.ts`, and `success` or `pagination` from `src/common/http/response.ts`.
- **Parse timestamps**. `src/platform/time/time.service.ts` (`TimeService`).
<!-- @feature:auth:start -->
- **Work with users**. Follow `src/modules/users/dto/user.dto.ts`. Reuse `MaxUtf8Bytes` from `src/common/dto/password.ts` and `textSearchPage` from `src/platform/database/text-search.ts`.
<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->
- **Work with roles**. `src/modules/roles/roles.service.ts` owns role operations.
<!-- @feature:rbac:end -->
<!-- @feature:audit:start -->
- **Record audit events**. `src/common/audit/audit.service.ts` (`AuditService`).
<!-- @feature:audit:end -->
- **Add a feature**. `src/tools/generate-feature.ts` (`generateFeature`) backs `npm run generate:feature`. Check the generated `backend-template.json` for enabled features.

This repository is a standalone, modular **NestJS 12 + TypeScript + Prisma** backend supporting **PostgreSQL** and **MySQL**. Every AI agent and contributor must follow these rules.

## Module workflow

1. Read the [developer guide](docs/GUIDEBOOK.md) and the nearest existing module. In a generated project, use `backend-template.json` to identify the selected database and features. Preserve the generated `.env`.
2. Trace the controller through its DTO, guards, service and repository. Reuse `EndpointPolicyService`, `PageQueryDto` and `pagination`. Use `payment-histories.module.ts` for the module and `PaymentHistoriesModule` for the class.
3. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project with its prerequisites. Keep generated routes offline until permissions, ownership checks and response fields have tests. Preview the diff before repeating a generator.
4. Review the endpoint contract and both migration histories in the source repo. Run the [verification steps](docs/GUIDEBOOK.md#verification) for the chosen provider. Report the commands, results, skipped checks and rollback path.

The rules below apply to features present in this checkout. For a reduced project, use the codebase map above and check the available commands before running the full-template examples.

## 1. Engineering Discipline & Bootstrap (`/shadow-monarch`, `/shadow-bootstrap`)

- **Strict TypeScript:** Keep `npm run typecheck` (`tsc --noEmit`) clean. Never introduce `any` or unsafe assertions (`as Type`, `!`); allow `unknown` strictly at external boundaries and narrow immediately via DTO validation or type guards.
- **Architectural Boundaries:** Trace `endpoint.registry.ts -> controller -> class DTO -> service -> platform adapter -> Prisma schema -> migration` before editing. Controllers handle HTTP via validated class DTOs, services own use cases and transactions, and `src/platform/` owns external I/O.
- **Minimal Reversible Changes & Dead Code Hygiene:** Keep diffs surgical and remove unused imports, DTOs, providers, helpers, and dead code during every change.
- **Read-Only Git Default:** Never run unrequested `commit`, `push`, `merge`, `rebase`, `reset --hard`, or `clean -fd`.
- **Fail-Fast Startup Config:** Validate environment variables in `src/config/` at startup and reject placeholder secrets (case-insensitively) in production. Store all instants in UTC and format only at presentation boundaries.
- **Observability & Lifecycle:** Emit structured JSON logs with `X-Request-ID` propagation and recursive secret/PII/cookie redaction (zero raw `console.log` in request paths). Keep `/health`, `/live`, and `/ready` separate and drain HTTP/workers cleanly on `SIGTERM`.
- **Honest Readiness Tiers:** Report status strictly as `IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE` with exact commands, exit codes, and `PASS | FAIL | NOT_RUN | BLOCKED | NOT_APPLICABLE` surfaces. Never infer DB or production readiness from service-free checks alone.

## 2. Security & Authentication (`/shadow-sec`, `/shadow-auth`)

- **OWASP ASVS 5.0 Baseline:** Use parameterized Prisma queries only (zero string-interpolated SQL). Enforce canonical path containment for local storage and magic-byte + MIME + size validation on uploads.
- **Browser & Docs Defenses:** Configure exact-origin CORS (fail-closed in production) and apply strict `Content-Security-Policy` + SRI on `/docs`.
- **JWT & Passwords:** Pin JWT signing algorithms and verify `token_use`. Hash passwords with strong bcrypt cost and preserve timing-safe verification for unknown accounts.
- **Refresh Sessions & Cookies:** Rotate opaque refresh tokens on every refresh, revoke the token family on replay/reuse, and enforce `REFRESH_TOKEN_IDLE_DAYS` and `REFRESH_TOKEN_ABSOLUTE_DAYS`. Set refresh cookies with `HttpOnly`, mandatory `Secure` in production, and `SameSite`, backed by the `X-Requested-With` CSRF guard.
- **RBAC & Rate Limiting:** Authorize against the grants in the database or the access cache of section 5, never against token claims, and enforce anti-privilege-escalation invariants. Rate-limit login by both IP and normalized account identifier; require shared Redis rate limiting across multiple replicas.

## 3. API & Contract Governance (`/shadow-api`)

- **Strict input:** Refuse unknown fields, unknown query parameters, wrong types, empty or blank names, repeated IDs and values over their limit. Never ignore or convert them silently. The limits are listed in [docs/API.md](docs/API.md#input-limits).
- **Authoritative OpenAPI Source:** Register every HTTP route in `src/common/endpoint/endpoint.registry.ts` using `@Endpoint` and define contracts with `class-validator`, `class-transformer`, `ValidationPipe`, and `@nestjs/swagger` (do not add Zod or JSDoc API contracts). Export with `npm run api-docs` and check with `npm run verify:contract`.
- **Input & Output Contracts:** Reject unknown request fields (`forbidNonWhitelisted`), serialize via explicit Response DTOs (never raw Prisma entities, password hashes, or token hashes), and bound pagination (`limit <= 100`).
- **Errors, Docs Gating & Idempotency:** Return leak-free 5xx error envelopes, gate `/docs` and `/docs/specs/*` behind `DOCS_ENABLED=false` in production, and design retryable mutations for idempotent handling.

## 4. Database & Data Lifecycle (`/shadow-db`, `/shadow-data`)

- **Independent Provider Histories:** Keep PostgreSQL (`prisma/migrations/`) and MySQL (`prisma/mysql/`) histories strictly separate. Never edit or rewrite released migrations, and never auto-migrate or seed during HTTP startup.
- **Lock-Safe Evolution:** Write future production migrations with `lock_timeout`, `CREATE INDEX CONCURRENTLY`, `NOT VALID` followed by `VALIDATE CONSTRAINT`, and Expand-Contract steps. Index foreign keys explicitly.
- **Transaction Boundaries:** Commit required audit logs in the same Prisma `$transaction` as the business mutation. Keep local/S3 storage, SMTP, and external HTTP I/O outside open DB transactions.
- **Seeding:** Keep `src/tools/seed.ts` idempotent and reject demo/placeholder admin passwords in production.

## 5. Cache, Jobs, Realtime & Email (`/shadow-cache`, `/shadow-concurrency`, `/shadow-realtime`, `/shadow-email`)

<!-- @feature:auth && redis:start -->
- **Access cache:** `src/common/cache/access-cache.service.ts` keeps user status and role permissions for at most `ACCESS_CACHE_TTL_SECONDS` (60 seconds). Mark every endpoint that changes access, moves money or cannot be undone with `live(...)`, so it always reads the database. Clear the cache through `users.clear(id)` or `roles.clear()` of `AccessCacheService`, only after the commit. Never grant access from a failed read. Without Redis, checks go to the database.
<!-- @feature:auth && redis:end -->
- **Caching:** Key cached responses by route path (including `{id}` params), query string, principal/role scope, and version/generation. Re-check authorization on sensitive cache hits, apply security headers on cached responses, set finite TTLs, avoid global single-row lock contention on unrelated writes, and never run `KEYS *` or `FLUSHDB`.
- **Durable Email Outbox:** Enqueue email jobs inside the DB transaction and process via `npm run worker` using `FOR UPDATE SKIP LOCKED` leases, full-jitter exponential backoff, bounded concurrency, and graceful `SIGTERM` draining.
- **SSE Streams:** Send `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`, enforce per-user and per-instance connection caps, check active auth/revocation mid-stream, never pass long-lived JWTs in URL query strings, use short DB reads (no open tx while streaming), and abort open streams cleanly on `SIGTERM`.
- **Email Safety:** Reject `\r`, `\n`, and `\0` in `From`, `To`, `Subject`, and notification titles. Enforce non-production sink/allowlist guards whenever `SMTP_ENABLED=true`, and never send SMTP synchronously inside a DB transaction.

## TypeScript and NestJS rules

Follow these in addition to the numbered sections.

- Keep `strict` mode. No `any`, no `!`, no `@ts-ignore`, and no type assertions on data from outside. Parse it with a schema and use the parsed value.
- Await, return or handle every promise. An unhandled rejection can stop the process.
- Give every Redis or network call a time limit. While Redis reconnects, ioredis keeps commands in a queue, so a missing limit turns an outage into hanging requests.
- Never block the event loop. Use the asynchronous versions of file, hash and compression calls on request paths.
- Keep request state in `AsyncLocalStorage` or parameters, never in a module variable. Requests share the process.
- Describe every route in `endpoint.registry.ts`. Startup compares the registry with the controllers.
- Use `@IsOmittable()` for optional fields. `@IsOptional()` skips every other check when the value is `null`.
- Put `@Trim()` above `@MinLength(1)`, or a name made of spaces passes.
- Check sort columns with `sortColumn()`. Do not fall back to another column silently.
- Keep providers free of request state. They are singletons.

## 6. Operations & Containers (`/shadow-ops`)

- Run `Dockerfile` as a non-root `USER`, pin base images, and never bake secrets into `Dockerfile` `ENV` layers.
- Enforce `mem_limit`, `json-file` log rotation (`max-size`/`max-file`), and fail-closed `:?` credential interpolation in Compose manifests; never bind internal DB/Redis ports on `0.0.0.0` in production.
- Use disposable test databases and owned resource names/labels with `try/finally` teardown; never run global Docker prunes or blanket process kills.

## 7. Verification & Runtime Commands

```sh
# Service-free verification
npm run format:check          # Prettier formatting check
npm run build                 # prisma generate + nest build
npm run typecheck             # Strict tsc --noEmit
npm run prisma:validate       # Validate Prisma schema
npm run api-docs              # Export openapi.json from live NestJS DocsService
npm run verify:contract       # Verify endpoint registry and OpenAPI contract
npm run verify:template       # Full service-free gate (build + typecheck + prisma + contract + unit)

# Database, optional services & runtime operations
npm run test:database         # Real PostgreSQL/MySQL integration suite (disposable DB required)
npm run test:redis            # Optional Redis integration suite
npm run test:s3               # Optional S3 integration suite
npm run prisma:migrate:deploy # Apply released migrations explicitly
npm run seed                  # Idempotent system seed
npm start                     # Start compiled HTTP API
npm run worker                # Run outbox email worker
npm run uploads:cleanup       # Run orphan upload cleanup (dry-run first)
```
