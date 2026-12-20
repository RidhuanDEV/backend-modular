# Modular Go Backend

A typed backend starter for teams building a new API with **PostgreSQL or MySQL**. It gives you Chi, Huma, sqlc, and Goose, connected authentication and permissions, and explicit database and worker commands so you can start with application features.

[![CI](https://github.com/RidhuanDEV/golang-backend/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/RidhuanDEV/golang-backend/actions/workflows/ci.yml)
[![Go](https://img.shields.io/badge/Go-1.27.5-blue?style=flat-square)](https://github.com/RidhuanDEV/golang-backend) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169e1?style=flat-square)](.env.example) [![MySQL](https://img.shields.io/badge/MySQL-8.4-4479a1?style=flat-square)](.env.mysql.example) [![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)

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
| Manual | Go 1.27.5, plus an application-owned database |
| Docker | Docker Engine/Desktop using Linux containers and Docker Compose v2; host application SDKs are not required |
| Optional features | Redis for shared quotas/cache; S3 storage and SMTP only when enabled |

Compose fixtures use PostgreSQL 18 and MySQL 8.4. These are the checked-in fixture versions, not a blanket minimum-version claim for other deployments. Native requirements and locks belong to this framework.

## Quick start

Run these commands from the framework checkout or generated project. If the CLI already generated your project, keep its ignored `.env` and follow `GETTING-STARTED.md`; do not overwrite generated secrets.

### 1. Install dependencies

```sh
go mod download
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

Inside an unrelated Go workspace, set `GOWORK=off` for these commands. The native initializer `go run ./cmd/initproject ../my-api` can generate a separate project with fresh settings.

### 3. Migrate, seed, and start

```sh
go run ./cmd/migrate
go run ./cmd/seed
go run ./cmd/api
```

Migrations run explicitly before new API replicas. Seed is a separate command; HTTP startup never changes the schema or creates accounts. Open [http://localhost:8080/docs](http://localhost:8080/docs) after the server starts.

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
docker compose run --rm --entrypoint seed app
```

### MySQL source checkout

```sh
docker compose -f compose.mysql.yaml up --build -d --wait
docker compose -f compose.mysql.yaml run --rm --entrypoint seed app
```

A CLI-generated MySQL project already uses the selected provider as its active Compose file, so follow `GETTING-STARTED.md` with ordinary `docker compose` commands. Compose waits for migration success and runs a separate worker; seed remains explicit. API containers run without root privileges. Development dependency ports bind to localhost.

## API documentation

At the default API port **8080**:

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
cmd/api/                   # HTTP process entrypoint
cmd/migrate/               # Explicit database migration command
cmd/seed/                  # Explicit initial-data command
cmd/worker/                # Email worker process
internal/app/              # Dependency composition
internal/httpapi/          # Transport, DTOs, Huma operations, and policies
internal/db/               # Goose migrations, sqlc queries, and generated adapters
internal/auth/, user/, ... # Feature use cases
docs/                      # Module, testing, and operations guides
```

### Responsibility boundaries

Huma operations and transport DTOs live in internal/httpapi. Feature services own use cases. SQL queries live in internal/db/queries; sqlc produces the typed database methods. cmd/api and internal/app wire concrete dependencies.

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
go run ./cmd/worker
```

The included outbox worker handles retries and lease recovery. SMTP is **at least once**: a crash after SMTP accepts an email can cause duplicate delivery.

Uploads validate configured size and file signatures. Local/S3 storage and SQL cannot share one transaction; compensation and grace-period cleanup reduce orphaned objects. Cleanup is a separate command, dry-run first, never an API startup task. See the reference and upgrade guide for download semantics, retention, and cleanup commands.

## Add a module

Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) for an owner-scoped read example. Check the [codebase map](AGENTS.md#codebase-map) before adding helpers. The [developer guide](docs/GUIDEBOOK.md) covers verification and rollback.

Follow [the Go module guide](docs/module-guide.md). Define the use case and public contract, add the selected provider migration, register its endpoint/policy, and grant its permission explicitly.

## Testing

```sh
go vet ./...
go test ./...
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
| [Testing](docs/TESTING.md) | Test commands and what to cover |
| [Technical reference](docs/REFERENCE.md) | Detailed contracts, settings, examples, and implementation reasoning |
| [Hardening upgrade](docs/HARDENING-UPGRADE.md) | Read before changing an existing installation |
| [docs/module-guide.md](docs/module-guide.md) | Adding a module and database queries |
| [docs/testing.md](docs/testing.md) | Service-free, database, and generation checks |
| [docs/contract-parity.md](docs/contract-parity.md) | Contract parity and intentional differences |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Deployment, backup, and restoration |
| `GETTING-STARTED.md` (CLI-generated projects) | Commands matching your chosen framework, database, ports, and run mode |

## License

[MIT](LICENSE). Source: [RidhuanDEV/golang-backend](https://github.com/RidhuanDEV/golang-backend).

## Code formatting

gofmt uses native Go layout and tabs. It preserves multiline composite literals but does not enforce a maximum line width; write larger payloads with one field per line.

```sh
make format
make format-check
```

Formatting changes layout only. Keep complex payloads multiline and preserve migration history. A width target is a wrapping preference, not a hard limit for strings or comments.
