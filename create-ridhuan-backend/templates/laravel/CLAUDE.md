# CLAUDE.md — Laravel

Read the [engineering contract](AGENTS.md) before editing. Use its [codebase map](AGENTS.md#codebase-map) for names, entry points and reusable helpers. Follow the [module workflow](AGENTS.md#module-workflow) when extending a feature.

## Start

Use the [developer guide](docs/GUIDEBOOK.md) and [README](README.md) for setup. If `backend-template.json` exists, check its database and enabled features before choosing commands. Keep generated secrets private.

## Add a module

Follow `EndpointRegistry` through the request, controller, service and resource. Reuse `BackendRequest`, `Input` and `Api`. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project. Confirm the required features exist before wiring a private route.

## Verification Commands

Use the [verification checklist](docs/GUIDEBOOK.md#verification) for the example. These commands cover the full source checkout. On a reduced project, run only applicable checks and report any gaps.

```sh
composer build                               # autoload + backend:verify-contract + backend:openapi-export
composer analyse                             # PHPStan / Larastan level max (no baseline)
npm ci --ignore-scripts && npm run format:check
php vendor/bin/phpunit
```

## Top Non-Negotiables

1. Require `declare(strict_types=1);`, explicit types, `readonly` DTOs, allowlisted API Resources, and zero-baseline PHPStan `level: max`.
2. Never auto-migrate or seed on HTTP startup; preserve separate PostgreSQL and MySQL migrations with zero SQLite fallback, and never edit released migrations.
3. Commit required audit logs in the same DB transaction as mutations; keep SMTP/S3/network I/O outside DB transactions.
4. Enforce distinct `APP_KEY` and `JWT_SECRET`, database-backed RBAC with the cleared-on-change access cache, pinned JWT algorithms + `token_use`, rotating refresh tokens with family revocation, and `DOCS_ENABLED=false` in production.
5. Keep Git read-only unless explicitly instructed; clean only owned test fixtures in `finally`; report honest readiness tiers and untested surfaces.

Before writing code, read the [PHP and Laravel rules](AGENTS.md#php-and-laravel-rules).
