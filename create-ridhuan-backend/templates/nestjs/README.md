# Modular NestJS

A typed backend starter for teams building a new API with **PostgreSQL or MySQL**. It gives you NestJS 12, Prisma, and class-based DTO validation, connected authentication and permissions, and explicit database and worker commands so you can start with application features.

[![CI](https://github.com/RidhuanDEV/modular-nestjs/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/RidhuanDEV/modular-nestjs/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue?style=flat-square)](https://github.com/RidhuanDEV/modular-nestjs) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169e1?style=flat-square)](.env.example) [![MySQL](https://img.shields.io/badge/MySQL-8.4-4479a1?style=flat-square)](.env.mysql.example) [![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)

**Start here:** [Requirements](#requirements) · [Quick start](#quick-start) · [Docker](#docker-quick-start) · [API docs](#api-documentation) · [Structure](#project-structure) · [Guides](#documentation).

## Features

- Typed public request/response contracts and feature boundaries.
- JWT access tokens, rotating opaque refresh tokens, and database-backed permissions (RBAC).
- Transactional audit logging for required mutations.
- Persisted notifications and Server-Sent Events (SSE) for recipient updates.
- A separate SQL email outbox worker with retry and lease recovery; SMTP is optional.
- Local or S3-compatible file storage with validation and explicit cleanup.
- Optional Redis caching and shared rate limiting.
- Separate provider migration histories, explicit seeding, health probes, and API docs.
- Docker Compose and tests against real PostgreSQL/MySQL databases.

## Requirements

| Run mode | You need |
| --- | --- |
| Manual | Node 24.15+ (below 27) and npm, plus an application-owned database |
| Docker | Docker Engine/Desktop using Linux containers and Docker Compose v2; host application SDKs are not required |
| Optional features | Redis for shared quotas/cache; S3 storage and SMTP only when enabled |

Compose fixtures use PostgreSQL 18 and MySQL 8.4. These are the checked-in fixture versions, not a blanket minimum-version claim for other deployments. Native requirements and locks belong to this framework.

## Quick start

Run these commands from the framework checkout or generated project. If the CLI already generated your project, keep its ignored `.env` and follow `GETTING-STARTED.md`; do not overwrite generated secrets.

### 1. Install dependencies

```sh
npm ci
```

### 2. Configure your database and secrets

For a new PostgreSQL checkout:

```sh
cp .env.example .env
```

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Create a database owned by this application and edit `.env`: set **JWT_SECRET, ADMIN_PASSWORD, and matching database credentials**. Keep connection passwords consistent with your database service. Generate strong independent secrets; never use example values for deployment. Production requires explicit allowed browser origins.

### 3. Migrate, seed, and start

```sh
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:deploy
npm run build
npm run seed
npm start
```

Migrations run explicitly before new API replicas. Seed is a separate command; HTTP startup never changes the schema or creates accounts. Open [http://localhost:3000/docs](http://localhost:3000/docs) after the server starts.

### MySQL setup

```sh
cp .env.mysql.example .env
```

On PowerShell use `Copy-Item .env.mysql.example .env`. Configure the MySQL provider and connection credentials, then use the migrate/seed/start commands above.

Provider selection does not convert existing data. Never apply one framework's migration history to another application's database.

## Docker quick start

For a fresh source checkout, copy `.env.example` (or `.env.mysql.example` for MySQL) to `.env` and fill in the secrets described above. If the CLI already created `.env`, keep it.

### PostgreSQL

```sh
docker compose up --build -d --wait
docker compose exec app npm run seed
```

### MySQL source checkout

```sh
docker compose -f compose.mysql.yaml up --build -d --wait
docker compose -f compose.mysql.yaml exec app npm run seed
```

A CLI-generated MySQL project already uses the selected provider as its active Compose file, so follow `GETTING-STARTED.md` with ordinary `docker compose` commands. Compose waits for migration success and runs a separate worker; seed remains explicit. API containers run without root privileges. Development dependency ports bind to localhost.

## API documentation

At the default API port **3000**:

| Path | Purpose |
| --- | --- |
| `/docs` | API documentation viewer |
| `/docs/openapi.json` | Complete OpenAPI specification |
| `/docs/specs/user.json` | Example module-specific specification |
| `/live` | HTTP/process liveness |
| `/ready` | Required database and distributed-quota dependencies |
| `/health` | Lightweight compatibility health endpoint |

The docs paths are explicitly implemented by this template. Login/refresh returns the access token as `data.token` and the refresh credential as `data.refreshToken`. Protected requests use `Authorization: Bearer <access-token>`.

## Project structure

```text
src/main.ts                # Application startup and OpenAPI wiring
src/modules/               # Feature controllers, services, and DTOs
src/common/                # Registry, guards, audit, cache, and HTTP envelopes
src/platform/              # Database, Redis, storage, SMTP, and SSE adapters
src/tools/                 # Seed, feature generator, worker, and cleanup
prisma/                    # Independent PostgreSQL and MySQL migrations
contracts/                 # Endpoint baseline and intentional differences
docs/                      # Reference and upgrade guides
```

### Responsibility boundaries

Controllers handle HTTP using validated class DTOs. Services implement use cases; platform adapters own external services. The typed endpoint registry ties routes, permissions, policies, and OpenAPI together.

## Configuration and security

| Topic | What you need to know |
| --- | --- |
| Authentication | Access tokens last 15 minutes. Refresh tokens rotate; replay revokes their family. Keep signing settings consistent across replicas. |
| Permissions | Authorization uses the grants in the database, never the ones in a token. Grant new rights deliberately. |
| Audit | Required audit and its mutation share a transaction. Public snapshots exclude secrets. |
| Rate limiting | A local limiter is for one instance. Multiple API replicas require a shared Redis limiter and the framework's replica-count setting. |
| Cache | Redis cache is optional. It also keeps user status and role permissions for up to 60 seconds (`ACCESS_CACHE_TTL_SECONDS`) and clears them as soon as they change. Endpoints that change access always read the database. Without Redis, everything reads the database. |
| Time and CORS | Store instants in UTC and format at presentation boundaries. Configure exact browser origins for production. |
| Environment | Keep secrets out of Git/logs. Changes require restart or redeployment. |

The complete keys are in [.env.example](.env.example) and [.env.mysql.example](.env.mysql.example). See [technical reference](docs/REFERENCE.md) for endpoint policy, cache generation, provider, proxy, and audit details.

## Notifications, email, and storage

Notifications belong to their recipient. SSE streams persisted events using recipient-owned cursors and bounded batches; they do not keep a database transaction open while sending. Reconnect after token expiry using an authenticated stream, never a token in a URL. Large client counts require deployment-specific capacity tests.

SMTP is off by default. To process enabled email in manual mode, start a separate terminal after the native build:

```sh
npm run worker
```

The included outbox worker handles retries and lease recovery. SMTP is **at least once**: a crash after SMTP accepts an email can cause duplicate delivery.

Uploads validate configured size and file signatures. Local/S3 storage and SQL cannot share one transaction; compensation and grace-period cleanup reduce orphaned objects. Cleanup is a separate command, dry-run first, never an API startup task. See the reference and upgrade guide for download semantics, retention, and cleanup commands.

## Add a module

Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) for an owner-scoped read example. Check the [codebase map](AGENTS.md#codebase-map) before adding helpers. The [developer guide](docs/GUIDEBOOK.md) covers verification and rollback.

```sh
npm run build
npm run generate:feature -- invoices
```

The generator is a scaffold, not your business contract. Review fields, response DTOs, permissions, registry wiring, and provider migration drafts before using a new route.

## Testing

```sh
npm run verify:template
npm run test:database
```

Service-free checks and database acceptance are different. Integration checks need real PostgreSQL/MySQL and enabled external services; skipped or inconclusive tests are not passes. Use disposable test databases, not production data.

## Production and upgrades

Configure database TLS with hostname/CA validation, trusted ingress/proxies, exact CORS origins, secret storage, backups, and matched upload restoration. Local Docker dependency settings are development fixtures. Non-root containers, passing CI, and readiness probes do not establish production capacity, high availability, or a tested recovery procedure.

**Before applying migrations to persisted data**, read [HARDENING-UPGRADE.md](docs/HARDENING-UPGRADE.md). It covers refresh session idle/absolute lifetimes and logout, ordered SSE replay, the async outbox worker, retention, optional OpenTelemetry, and coordinated migration considerations.

## Documentation

| Document | Purpose |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Parts, order of checks, access cache and failures |
| [API](docs/API.md) | Endpoints, permissions, input limits and status codes |
| [Database](docs/DATABASE.md) | Tables, relations and migration rules |
| [Deployment](docs/DEPLOYMENT.md) | Release steps and checklist |
| [Testing](docs/TESTING.md) | Test commands and what to cover |
| [Technical reference](docs/REFERENCE.md) | Detailed contracts, settings, examples, and implementation reasoning |
| [Hardening upgrade](docs/HARDENING-UPGRADE.md) | Read before changing an existing installation |
| [contracts/README.md](contracts/README.md) | HTTP baseline and contract differences |
| `GETTING-STARTED.md` (CLI-generated projects) | Commands matching your chosen framework, database, ports, and run mode |

## License

[MIT](LICENSE). Source: [RidhuanDEV/modular-nestjs](https://github.com/RidhuanDEV/modular-nestjs).

## Code formatting

Prettier targets 80 columns, two spaces, and preserves explicitly multiline objects.

```sh
npm run format
npm run format:check
```

Formatting changes layout only. Keep complex payloads multiline and preserve migration history. A width target is a wrapping preference, not a hard limit for strings or comments.
