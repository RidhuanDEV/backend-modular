# Contributing

Read [AGENTS.md](AGENTS.md) and [README.md](README.md) before opening a pull request.

## Workflow

1. Create a focused topic branch from `main`.
2. Keep `declare(strict_types=1);` in all PHP files, pass PHPStan/Larastan `level: max` without baselines, and map public responses explicitly.
3. Keep `EndpointRegistry`, route definitions, and exported OpenAPI (`storage/app/openapi.json`) synchronized.
4. Maintain separate PostgreSQL and MySQL migrations under `database/migrations/{postgresql,mysql}`; never rewrite released migrations or fall back to SQLite.
5. Never commit `.env`, credentials, local storage uploads, or vendor/build artifacts.

## Verification

```sh
composer audit --no-interaction
php vendor/bin/phpstan analyse --memory-limit=1G --no-progress
php vendor/bin/phpunit --testsuite Unit
npm run format:check
```

For full database and Docker integration checks, see [docs/TESTING.md](docs/TESTING.md) and note any untested surfaces in your PR description.
