# CLAUDE.md — Modular NestJS

Use the [codebase map](AGENTS.md#codebase-map) to find module naming conventions, entry points, and reusable helpers.

Read [AGENTS.md](AGENTS.md) first; it defines the full engineering contract for this NestJS 12 + TypeScript + Prisma backend.

## Key Directories

- `src/main.ts` — NestJS bootstrap, middleware, and OpenAPI wiring
- `src/modules/` — Feature controllers, services, and class DTOs (`class-validator` / `@nestjs/swagger`)
- `src/common/` — Typed endpoint registry (`src/common/endpoint/endpoint.registry.ts`), guards, audit, cache, and HTTP envelopes
- `src/platform/`, `src/config/` — Database, Redis, storage, SMTP, SSE adapters, and startup config validation
- `src/tools/` — Explicit seed, OpenAPI export, contract verifier, feature generator, worker, and upload cleanup
- `prisma/`, `contracts/` — Separate PostgreSQL/MySQL migration histories and endpoint contract baselines

## Verification Commands

```sh
npm run format:check
npm run verify:template       # build + typecheck + prisma:validate + verify:contract + unit tests
npm run api-docs              # export openapi.json when contracts change
npm run test:database         # requires disposable PostgreSQL or MySQL
```

## Top Non-Negotiables

- Keep TypeScript strict (`npm run typecheck`): zero `any` or unsafe casts; narrow `unknown` at external boundaries.
- Register every HTTP route in `endpoint.registry.ts` with `@Endpoint` and class DTOs (no Zod or JSDoc API contracts).
- Serialize via explicit Response DTOs (never raw Prisma entities or credential hashes) and reject unknown input fields.
- Commit required audit logs in the same Prisma `$transaction` as mutations; keep storage/SMTP I/O outside DB transactions.
- Never edit released migrations, auto-migrate/seed on HTTP startup, or run unrequested git mutations (`commit`/`push`/`reset`).
- Report readiness honestly (`IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE`) and tear down owned test fixtures in `finally`.
