# CLAUDE.md — Modular Laravel

Use the [codebase map](AGENTS.md#codebase-map) to find module naming conventions, entry points, and reusable helpers.

Follow [AGENTS.md](AGENTS.md) for the complete engineering, security, database, caching, concurrency, SSE, email, and container contract.

## Key Directories

- `app/Modules/` — Feature modules (`Auth`, `Users`, `Roles`, `Permissions`, `Notifications`, `Uploads`, `System`) with FormRequests, readonly DTOs, services, models, policies, and Resources
- `app/Infrastructure/`, `app/Support/`, `app/Console/` — Storage/messaging/OTel adapters, endpoint registry, and explicit Artisan commands
- `database/migrations/{postgresql,mysql}/`, `database/seeders/` — Separate provider migrations and explicit idempotent seeding
- `routes/`, `contracts/endpoints.json`, `public/` — Registry-backed routes, authoritative endpoint inventory, and private-safe docroot
- `scripts/`, `tests/`, `docs/` — Verification scripts (`verify.mjs`), PHPUnit suites, and operating guides

## Verification Commands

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
4. Enforce distinct `APP_KEY` and `JWT_SECRET`, live-DB RBAC, pinned JWT algorithms + `token_use`, rotating refresh tokens with family revocation, and `DOCS_ENABLED=false` in production.
5. Keep Git read-only unless explicitly instructed; clean only owned test fixtures in `finally`; report honest readiness tiers and untested surfaces.
