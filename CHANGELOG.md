# Changelog

All notable changes to **`backend-modular`** and **`create-ridhuan-backend`** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and `create-ridhuan-backend` adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.1.1] - 2026-12-22

The first 2.1 release on npm. Version 2.1.0 was not published, so this release also contains everything listed under it.

### Changed

- **The CLI needs Node 22.22.2+, 24.15.0+ or 26.** Node 22.13 to 22.22.1, 24.0 to 24.14 and 25 are no longer supported, because `@inquirer/password` 7 needs newer versions. Generated backends keep their own requirements.
- The CLI is compiled with TypeScript 7. The compiled files did not change.
- mysql2 3.27.0 in the CLI, with upstream security fixes.

### Fixed

- Spring Boot and Laravel measure JSON bodies while they read them. A request without `Content-Length` can no longer pass the 1 MiB limit.

## [2.1.0] - 2026-12-21

### Added

- `--frontend react|vue|angular` writes `backend/` and `frontend/` with one README, one set of rules and one Compose file. It adds `auth` and `rbac`, and switches the backend to the refresh cookie. All eight backends are supported.
- A notification bell with live updates and a file upload control in all three frontends.
- `GET /api/auth/me` returns the caller's permission names.
- An access cache for user status and role permissions in all eight backends, with the `redis` feature. Entries last at most 60 seconds (`ACCESS_CACHE_TTL_SECONDS`, ASP.NET Core `Cache__AccessTtlSeconds`) and are cleared when access changes. Endpoints marked live always read the database.
- Architecture, API and database guides for each backend, and language rules in each `AGENTS.md`.
- Rust serves its OpenAPI document at `/docs` and `/docs/openapi.json`. Like the other backends, it hides both in production unless `DOCS_ENABLED=true`.
- Every operation in every OpenAPI document has a summary, and lists 503 when it needs the database.

### Changed

- Every backend refuses the same invalid input: unknown fields and query parameters, blank names, repeated permission IDs, emails over 255 characters, new passwords over 72 bytes and unknown sort columns. **Clients that relied on silent fixes now get 400 or 422.**
- Express accepts JSON bodies only. URL-encoded forms are no longer parsed.
- **Rust now follows the shared API.** Permissions are stored in the database and can be managed, roles list permission objects, users can be created, edited and deleted, changes answer 200 with data, the notification stream sends one event per item, and uploads accept PNG, JPEG and PDF up to 10 MiB. New passwords need 6 to 72 bytes. Migration 0005 turns `notifications.send` into `manage_notifications` and drops `roles.read`. A new role ends the user's sessions.
- Rust reads `RATE_LIMIT_MAX`, `TRUST_PROXY_HOPS` and `UPLOAD_MAX_BYTES`. Its error messages now name the problem.
- Rust routes cannot be registered without an access rule. Invalid requests without a valid token now get 401 before their body is checked.

### Fixed

- Spring Boot and Laravel ignored unknown fields. Spring Boot also accepted numbers as text.
- The CLI repeats an interrupted dependency installation once, and names the exit code when it still fails.
- Laravel's development server no longer stalls while a notification stream is open. It keeps one worker free, or refuses the stream when it has only one.
- Laravel answered 500 to an empty `page`. Spring Boot answered 503 to a very large one.
- Express and ASP.NET Core could stall for seconds when Redis was unreachable. Reads now fall back to the database at once.
- FastAPI no longer breaks a database connection when someone closes the page while the notification stream is reading.
- Express, NestJS, Go, ASP.NET Core and Laravel answered 500 while the database was down, and Spring Boot did so at login. All of them now answer 503.
- Every 401 carries the `WWW-Authenticate` header that HTTP requires.
- Refused requests carry `X-Request-ID` in Express, Spring Boot and Laravel too, also for broken bodies, missing tokens and unknown routes.
- Go logs the cause of every server error. FastAPI logs the line that failed. Rust adds the request ID to its log lines and answers 500 instead of dropping the connection when a handler panics.
- Spring Boot reported some of its own bugs as "Malformed request" (400). They are now logged and answered with 500.
- FastAPI answered 400 to a body over the limit. Spring Boot and Laravel did not limit JSON bodies. All now answer 413.

### Security

- mysql2 3.26.1 in Express and NestJS (GHSA-f763-mv98-7rv9), Tomcat 11.0.29 in Spring Boot (GHSA-hjgg-fgrg-v37h) and league/commonmark 2.11.1 in Laravel (GHSA-3jp3-hwvj-8g9p).

## [2.0.0] - 2026-12-14

### Changes since 1.8.8

- Preview a selection with `--dry-run`, save resolved options and regenerate into a new sibling. Existing generation commands remain available.
- Generate feature-specific module guidance and project files. Rust joins the stable menu with provider-specific migrations, storage recovery and smaller dependency sets.
- Verify catalog, scaffold and runtime evidence against the same archive. Keep Rust results separate from the 52 stable cases.
- Drop the unused Go conflict helper and update Rust `object_store` to 0.14.3. See the [dependency review](docs/DEPENDENCY-REVIEW-V2.md).

Follow the [migration guide](docs/MIGRATING-TO-V2.md) before applying changes to an existing service. Legacy Rust commands still accept `--experimental`. Consumers of the manifest should read Rust from `frameworks` and use `rustCases` for its quality report.

## [1.8.4] - 2026-12-11

### Security

- Patch the ASP.NET Core template's transitive `Microsoft.Bcl.Cryptography` dependency and .NET runtime to 10.0.16 for CVE-2026-128145. Pin the SDK and container build fixtures to the matching 10.0.405 release.
- Upgrade the Go template and its container builds to Go 1.27.5, chi to 5.5.0, and `golang.org/x/net` to 0.64.0 for security fixes.
- Upgrade the Laravel template to Laravel Framework 13.46.0 to resolve the six advisories reported by Composer.

## [1.8.3] - 2026-12-08

### Fixed

- Apply current uploader or root authorization on each Go and ASP.NET Core upload metadata request.
- Validate JSON media types in Go and report retry timing from the active rate limiter in ASP.NET Core.
- Validate Express request input once, keep cache failures free of request data, apply retry jitter in both Node.js workers, and reject invalid calendar dates in NestJS.
- Apply FastAPI security headers to disabled documentation and rate-limit responses.
- Create private dotenv files in the native Spring Boot and Laravel initializers and roll back generated module files after handled write failures.
- Serve Laravel OpenAPI documents for generated multiword module names and retain a safe fallback log during bootstrap failures.

## [1.8.2] - 2026-12-08

### Changed

- Updated `AGENTS.md` and `CLAUDE.md` across all seven backend templates with stack-specific naming conventions, module entry points, and references to reusable utilities.
- Verified the guides are included in generated PostgreSQL and MySQL projects. Spring Boot guidance now follows the configured Java package.

## [1.8.1] - 2026-12-08

### Added

- All seven backend templates support selecting which optional features to include in a generated project.

### Fixed

- Synchronized the Express, NestJS, Go, ASP.NET Core, FastAPI, Spring Boot, and Laravel snapshots with their updated dependencies and provider fixes.
- Updated generated FastAPI projects to format stripped feature sections and corrected MySQL connection verification for the updated driver.
- Fixed Compose acceptance coverage for worker retry timing, SSE admission, SMTP TLS recovery, and fixture port collisions.

## [1.8.0] - 2026-12-01

### Security
- **Laravel (`modular-laravel`):** Fixed cache key collision on parameterized GET routes (`user.get`, `role.get`, `permission.get`, `upload.get`) by including `$request->getPathInfo()`, applied security headers (including CSP) on cache hits and error responses, fixed production `CORS_ORIGINS` fail-closed guard, added structured JSON logging with secret/PII redaction, and updated Composer dependencies (`laravel/framework` 13.44.1, `symfony/*` 8.2.0) resolving 15 advisories to 0.
- **Spring Boot (`modular-springboot`):** Gated `DOCS_MODULE_SPEC` behind `DOCS_ENABLED=false`, added SSE `X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`, and per-user SSE caps, hardened case-insensitive secret validation, role name trimming, CSP, and guarded empty refresh family/token lookups.
- **NestJS (`nestjs`):** Fixed `GET /api/upload/:id` post-demotion authorization cache bypass, wired structured JSON logging with recursive redaction, parameterized SQL in `privilege.ts`, sanitized upload `originalname`, added SSE graceful shutdown hooks, removed dead `SseModule`, and upgraded `@nestjs/*` 12.6.3 / `multer` 2.5.0 / `nodemailer` 10.6.2 / `prisma` 7.10.1.
- **Express (`modular-express-typescript-starter-postgre`):** Normalized email casing in `loginAccountLimiter`, enforced `.strict()` on Zod request schemas, added canonical path containment on local storage, expanded Pino redaction and full 500 server-side logging, closed active SSE streams on `SIGTERM`, removed unused `bullmq`/`queue.service.ts`, removed `Dockerfile` build-stage `ENV` secrets, and upgraded `multer` 2.5.0 / `zod` 4.6.7 / `nodemailer` 10.6.2 / `prisma` 7.10.1.
- **FastAPI (`modular-fastapi`):** Added per-account login rate limiting, structured logging for 500/503 exceptions, moved `storage.put` outside open DB transactions, eliminated unnecessary global `cache_generation` write contention, added `token_use: "access"`, CSP, and S3 `ContentDisposition: attachment`.
- **Go (`modular-golang`):** Upgraded `github.com/go-chi/chi/v5` to `v5.4.0`, added per-user & global SSE caps, CSP, `X-Request-ID` character allowlisting, `pgxpool` bounds, and fail-closed Compose credentials.
- **ASP.NET Core (`modular-NET`):** Normalized `Bootstrap__Email` in seeder, replaced wildcard CORS headers/methods with explicit allowlists, added password `MaxLength(128)`, CSP, per-user/global SSE caps, and reduced `cache_generation` write contention.
- **Cross-stack (`/shadow-ops`, `/shadow-auth`, `/shadow-email`):** Added `mem_limit` and `json-file` log rotation across all 7 stacks' Compose manifests, dynamic refresh cookie `Max-Age` from `REFRESH_TOKEN_IDLE_DAYS`, production `REFRESH_COOKIE_SECURE=true` enforcement, email CRLF rejection, non-production email sink/allowlist guards, and full-jitter retry backoff.

### Fixed
- **CLI (`create-ridhuan-backend`):** Fixed Spring Boot package relocation crash on `--java-package com.example` / `com.example.backend.api`, prevented Go scaffolder from corrupting `backend-template.json` provenance URLs and upstream doc links, validated `--s3-endpoint` before `new URL()`, randomized default S3 access keys, and omitted stale `template-manifest.json` from generated projects.

### Added
- Standardized `AGENTS.md` and `CLAUDE.md` across root and all 7 framework submodules (auto-bundled via `prepare-templates.mjs`).
- Open-source SDLC governance files: `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md`, GitHub Issue/PR templates, and `.github/dependabot.yml`.
- Snapshot drift verification (`git status --porcelain -- templates/`) and job timeouts in `.github/workflows/cli-templates.yml`.

## [1.7.1] - 2026-10-18

### Changed
- Synchronized bundled templates across all 7 frameworks (Express, NestJS, Go, ASP.NET Core, FastAPI, Spring Boot, Laravel) with OpenAPI contract fixes, pure RBAC invariants, optional `HttpOnly` refresh cookie transport, and idle/absolute refresh session lifetimes.
