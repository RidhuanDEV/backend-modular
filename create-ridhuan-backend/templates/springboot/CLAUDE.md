# CLAUDE.md — Modular Spring Boot

Use the [codebase map](AGENTS.md#codebase-map) to find module naming conventions, entry points, and reusable helpers.

Follow [AGENTS.md](AGENTS.md) for the complete engineering, security, database, caching, concurrency, SSE, email, and container contract.

## Key Directories

- Java package root under `src/main/java/` — Find `BackendApplication.java` in the configured package. Feature packages sit alongside `config`, `operations`, and `platform`.
- `src/main/resources/` — `application*.yaml`, `contracts/`, and Flyway migrations (`db/migration/postgresql`, `db/migration/mysql`)
- `contracts/endpoints.json` — Authoritative endpoint inventory verified against `EndpointRegistry` at startup
- `src/test/` — Unit, stream, storage, and Testcontainers dual-provider integration tests (`CoreTest`, `SchemaTest`, `SystemsTest`)
- `scripts/`, `docs/` — Verification runners (`verify-stage.ps1`, `verify-dependencies.ps1`), Docker helpers, and guides

## Verification Commands

```sh
./mvnw -B -Dmaven.test.skip=true package   # Windows: .\mvnw.cmd -B "-Dmaven.test.skip=true" package
./mvnw -B spotless:check
./mvnw -B test
pwsh -File scripts/verify-stage.ps1 -SkipDocker
```

## Top Non-Negotiables

1. Keep Java 25, `-Werror`, JSpecify + NullAway, and Spotless clean; zero raw generics, unchecked casts, or raw JPA entity responses.
2. Never auto-migrate or seed in `--app.mode=http`; preserve separate PostgreSQL and MySQL Flyway histories and never edit released SQL migrations.
3. Commit required audit logs in the same DB transaction as mutations; keep SMTP/S3/network I/O outside retryable DB transactions.
4. Enforce live-DB RBAC, pinned JWT algorithms + `token_use`, rotating refresh tokens with family revocation, and `DOCS_ENABLED=false` in production.
5. Keep Git read-only unless explicitly instructed; clean only owned test containers in `finally`; report honest readiness tiers and untested surfaces.
