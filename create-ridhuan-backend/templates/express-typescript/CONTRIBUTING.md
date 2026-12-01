# Contributing

1. Branch from `main` and keep changes focused. Read `AGENTS.md` and `DEVELOPER-GUIDE.md` before changing module boundaries or contracts.
2. For API changes, update `src/core/http/endpoint-registry.ts`, Zod request/response schemas, and mappers, then regenerate and verify OpenAPI output (`npm run api-docs` and `npm run api-docs:check`).
3. For database changes, keep PostgreSQL (`prisma/migrations/`) and MySQL (`prisma/mysql/`) histories independent; never edit released migrations.
4. Keep strict TypeScript clean (no `any` or unsafe assertions) and add or update unit, contract, and integration coverage as appropriate.
5. Run the service-free verification gates (`npm run format:check`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm run verify:template`). Database integration checks (`npm run test:database`) require a disposable PostgreSQL or MySQL instance; note any gate you could not run in your pull request.
6. Never commit `.env`, credentials, uploaded files, or build artifacts.

See [DEVELOPER-GUIDE.md](DEVELOPER-GUIDE.md), [docs/REFERENCE.md](docs/REFERENCE.md), and [docs/HARDENING-UPGRADE.md](docs/HARDENING-UPGRADE.md) for architecture, contract, and operational details.
