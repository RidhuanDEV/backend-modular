# CLAUDE.md — Spring Boot

Read the [engineering contract](AGENTS.md) before editing. Use its [codebase map](AGENTS.md#codebase-map) for names, entry points and reusable helpers. Follow the [module workflow](AGENTS.md#module-workflow) when extending a feature.

## Start

Use the [developer guide](docs/GUIDEBOOK.md) and [README](README.md) for setup. If `backend-template.json` exists, check its database and enabled features before choosing commands. Keep generated secrets private.

## Add a module

Start at `EndpointRegistry`, then inspect the controller, service and repository. Reuse `EndpointPolicy` and `Api.Success` for the contract. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project. Confirm the required features exist before wiring a private route.

## Verification Commands

Use the [verification checklist](docs/GUIDEBOOK.md#verification) for the example. These commands cover the full source checkout. On a reduced project, run only applicable checks and report any gaps.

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
4. Enforce database-backed RBAC with the cleared-on-change access cache, pinned JWT algorithms + `token_use`, rotating refresh tokens with family revocation, and `DOCS_ENABLED=false` in production.
5. Keep Git read-only unless explicitly instructed; clean only owned test containers in `finally`; report honest readiness tiers and untested surfaces.

Before writing code, read the [Java and Spring rules](AGENTS.md#java-and-spring-rules).
