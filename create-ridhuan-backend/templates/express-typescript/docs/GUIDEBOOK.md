# Express TypeScript developer guide

## Start

Use the [README](../README.md) for setup and the [codebase map](../AGENTS.md#codebase-map) to locate existing helpers. Run commands from the project root. Keep the CLI-generated `.env` private and check `backend-template.json` for the selected features and database. For a source checkout, follow the README's environment setup first.

Use an isolated development database. With dependencies installed and `DB_PROVIDER` matching `DATABASE_URL`, run `npm run prisma:migrate:deploy`, `npm run build` and `npm start`. Check `/ready` on the configured port before changing the project. Stop the server with Ctrl+C.

## PaymentHistory walkthrough

The example below adds a read-only history of synthetic payments. An authorized user can see their own records. No client supplies an owner ID. The example is a development exercise, so the endpoints only exist after implementation.

Use a **full** project on a clean branch. The CRUD scaffold references authentication, RBAC, audit and cache helpers. For a reduced profile, open a separate full example project. Keep the protected route out of a project that lacks its access controls.

### 1. Generate and inspect

```sh
npm run make:crud -- payment-history
```

The singular input creates `src/modules/payment-history/`. It also updates module and permission constants, the endpoint registry, `src/app.ts` and the Postman collection. Review the diff before starting the API. A second invocation exits with an existing-module error before rewriting those files. If the first run was interrupted, inspect the partial diff before trying again.

Keep only `payment-history.list` and `payment-history.get` in the registry and route mounts. Retain the two GET requests under `/api/payment-histories` in Postman. Remove unused create, update and delete handlers, methods, DTOs, permissions and related imports. The generator does not create a Prisma model.

### 2. Define the data contract

Add a `PaymentHistory` model with a UUID string `id`, an `ownerId` matching the local user ID type, integer `amountMinor`, a three-letter `currency` and timestamps `createdAt` and `updatedAt`. Index the owner and stable sort columns. Use synthetic amounts such as 12500 minor units of USD. Keep the owner out of the response DTO, Zod response schema and selectable fields.

| Provider | Model source | Migration history |
|---|---|---|
| PostgreSQL | `prisma/schema.prisma` | `prisma/migrations/` |
| MySQL | `prisma/mysql/schema.prisma` | `prisma/mysql/migrations/` |

Use the provider selected by `prisma.config.ts`. In an isolated development database, run `npm run prisma:migrate -- --name add_payment_history --create-only`. Review the SQL before applying it. Stop on a reset prompt. For a reusable template change, prepare and test independent migrations for both providers. Preserve existing migration files.

### 3. Scope reads at the data boundary

Keep `PAYMENT_HISTORY_PERMISSIONS.VIEW` in `src/core/http/endpoint-registry.ts`. Its generated value is `view_payment-history`. Review the role grants in the seed path and grant read access explicitly. Pass `requireAuthenticatedUser(req).id` from both controller methods through the service. Replace unscoped repository reads with a predicate that includes the owner.

For example, after adding the model, use this lookup in `payment-history.repository.ts` with its existing Prisma import.

```ts
interface PaymentHistoryRow {
  id: string;
  amountMinor: number;
  currency: string;
  createdAt: Date;
}

async function findOwnedPayment(
  id: string,
  ownerId: string,
): Promise<PaymentHistoryRow | null> {
  return prisma.paymentHistory.findFirst({
    where: { id, ownerId },
    select: { id: true, amountMinor: true, currency: true, createdAt: true },
  });
}
```

Return the same 404 for absent and inaccessible rows. In the list operation, combine the owner constraint with validated filters using Prisma `AND`. Pass the same constraint to `findMany` and `count`. Use a stable tie-breaker on `id`. Reuse `buildPaginationMeta` and `sendSuccess` and adjust `toPaymentHistoryResponse` to accept the selected fields and serialize the timestamp with `toISOString()`.

Set both registry entries to `cache: "off"` and remove the scaffold's service-level cache reads and writes for these operations. Its default list key only describes the query, so two authorized users could otherwise share results.

## Verification

Run these checks after completing the model and handlers.

```sh
npm run prisma:migrate:deploy
npm run verify:template
```

Use a disposable full-profile fixture for `npm run test:database`. Add an integration test with two separately authorized owners. Query the same page as both users and assert that IDs and totals stay isolated. Verify 401 without a token, 403 without permission, 404 for the other owner's ID, 400 for `limit=101`, and 200 with an empty list for an owner without records. Check that OpenAPI and Postman expose only the two intended reads.

## Operations

Before rollout, apply the reviewed additive migration once, then start the API and check `/health`, `/live` and `/ready`. Trace a failed request by request ID and endpoint ID without logging tokens, payment data or environment values. If readiness fails, check database connectivity, the selected provider and any configured quota store. Roll back the API to the previous compatible build while keeping the additive table intact. Review a forward migration separately if the schema needs correction.
