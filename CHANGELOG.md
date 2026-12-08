# Changelog

All notable changes to **`backend-modular`** and **`create-ridhuan-backend`** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and `create-ridhuan-backend` adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
