# Contributing

1. Branch from `main` and keep changes focused. Read `AGENTS.md` and `docs/REFERENCE.md` before changing module boundaries or contracts.
2. For API changes, update `src/common/endpoint/endpoint.registry.ts`, class DTOs (`class-validator` / `class-transformer` / `@nestjs/swagger`), and controllers, then regenerate and verify OpenAPI output (`npm run api-docs` and `npm run verify:contract`).
3. For database changes, keep PostgreSQL (`prisma/migrations/`) and MySQL (`prisma/mysql/`) histories independent; never edit released migrations.
4. Keep strict TypeScript clean (no `any` or unsafe assertions) and add or update unit, contract, and integration coverage as appropriate.
5. Run the service-free verification gates (`npm run format:check`, `npm run build`, `npm run typecheck`, `npm run prisma:validate`, `npm run verify:template`). Integration suites (`npm run test:database`, `npm run test:redis`, `npm run test:s3`) require disposable services; note any gate you could not run in your pull request.
6. Never commit `.env`, credentials, uploaded files, or build artifacts.

See [README.md](README.md), [docs/REFERENCE.md](docs/REFERENCE.md), and [docs/HARDENING-UPGRADE.md](docs/HARDENING-UPGRADE.md) for setup, contract, and operational details.
