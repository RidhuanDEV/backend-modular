# CLAUDE.md — Express TypeScript

Read the [engineering contract](AGENTS.md) before editing. Use its [codebase map](AGENTS.md#codebase-map) for names, entry points and reusable helpers. Follow the [module workflow](AGENTS.md#module-workflow) when extending a feature.

## Start

Use the [developer guide](docs/GUIDEBOOK.md) and [README](README.md) for setup. If `backend-template.json` exists, check its database and enabled features before choosing commands. Keep generated secrets private.

## Add a module

Trace the route through its Zod schema, controller, service, Prisma repository and response mapper. Reuse `endpointPolicy` and `projectFields`. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project. Confirm the required features exist before wiring a private route.

## Verification Commands

Use the [verification checklist](docs/GUIDEBOOK.md#verification) for the example. These commands cover the full source checkout. On a reduced project, run only applicable checks and report any gaps.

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

Before writing code, read the [TypeScript and Express rules](AGENTS.md#typescript-and-express-rules).
