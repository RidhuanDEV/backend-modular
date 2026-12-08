# CLAUDE.md — Modular Express TypeScript

Use the [codebase map](AGENTS.md#codebase-map) to find module naming conventions, entry points, and reusable helpers.

Read [AGENTS.md](AGENTS.md) first; it defines the full engineering contract for this Express 5 + TypeScript + Prisma + Zod backend.

## Key Directories

- `src/app.ts`, `src/server.ts` — Express composition root and HTTP lifecycle
- `src/modules/` — Feature routes, controllers, Zod schemas, services, and repositories
- `src/core/`, `src/config/`, `src/docs/` — Auth, RBAC, audit, cache, jobs, SSE, env config, and OpenAPI compiler
- `src/scripts/` — Explicit seed, OpenAPI generator, CRUD scaffold, email outbox worker, and upload cleanup
- `prisma/` — Separate PostgreSQL (`prisma/migrations/`) and MySQL (`prisma/mysql/`) migration histories
- `tests/` — Unit, contract, and real-database integration suites

## Verification Commands

```sh
npm run format:check
npm run verify:template       # lint + unit/contract tests + api-docs:check + prisma validate
npx tsc --noEmit
npm run test:database         # requires disposable PostgreSQL or MySQL
```

## Top Non-Negotiables

- Keep TypeScript strict: zero `any` or unsafe assertions; validate `unknown` at boundaries with Zod.
- Keep `src/core/http/endpoint-registry.ts`, Zod schemas, and `src/docs/openapi.ts` as the single OpenAPI source; run `npm run api-docs` and `npm run api-docs:check`.
- Serialize via explicit Response DTOs (never raw Prisma rows or secrets) and reject unknown input fields.
- Commit required audit logs in the same Prisma `$transaction` as mutations; keep storage/SMTP I/O outside DB transactions.
- Never edit released migrations, auto-migrate/seed on HTTP startup, or run unrequested git mutations (`commit`/`push`/`reset`).
- Report readiness honestly (`IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE`) and tear down owned test fixtures in `finally`.
