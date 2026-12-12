# NestJS developer guide

## Start

Follow the [README](../README.md) for setup and the [codebase map](../AGENTS.md#codebase-map) for naming and reusable helpers. From a CLI project, inspect `backend-template.json` and preserve the generated `.env`. For a source checkout, set up the environment first. Run commands at the project root.

With dependencies installed, point `DB_PROVIDER` and `DATABASE_URL` at the same isolated development database. Run `npm run prisma:migrate:deploy`, `npm run build`, then `npm start`. Check `/ready` on the configured port and stop the server with Ctrl+C before editing.

## PaymentHistory walkthrough

Build a read-only list of synthetic payments owned by the signed-in user. The example describes a new feature. It requires a **full** project to exercise authentication and permissions. In a reduced project, use a separate full fixture for this exercise and keep the route disabled until access checks are available.

### 1. Register a module

Start with a clean branch. The generator runs compiled JavaScript, so build before invoking it.

```sh
npm run build
npm run generate:feature -- payment-histories
```

Use plural kebab-case for the folder and `PaymentHistory` for the singular model. The generator imports `PaymentHistoriesModule` in `src/app.module.ts`. Under `src/modules/payment-histories/` it creates `payment-histories.module.ts`, `payment-histories.controller.ts`, `payment-histories.service.ts`, `payment-histories.dto.ts` and `payment-histories.policy.ts`. The controller has a base path and no handlers. Running the command again should report that the feature is already registered and preserve edits. If generation was interrupted, inspect the folder and the module import together before retrying.

### 2. Own the data and migration

Create a Prisma model named `PaymentHistory`. Give it a UUID `id`, an `ownerId` matching the existing user ID, integer `amountMinor`, a three-letter `currency` and `createdAt`. Index `ownerId`, `createdAt` and `id` together. Use synthetic fixtures only.

| Provider | Model source | Migration history |
|---|---|---|
| PostgreSQL | `prisma/schema.prisma` | `prisma/migrations/` |
| MySQL | `prisma/mysql/schema.prisma` | `prisma/mysql/migrations/` |

For each supported provider use a separate development database with the matching environment. Run `npm run prisma:migrate:dev -- --name add_payment_history --create-only` and review the SQL before applying it. Stop if asked to reset a database. Preserve released migrations. Regenerate the client with `npm run prisma:generate` after schema changes.

### 3. Expose one protected read

1. Add `view_payment_histories` to the permission type and the explicit seed inventory. Grant it only to the test role intended to read history. Keep unrelated grants unchanged.
2. In `src/common/endpoint/endpoint.registry.ts`, define `payment-history.list` for `GET /api/payment-histories`. Set private access, internal rate limiting, read-only audit semantics, cache off and status 200. Add the public response class to `responseTypes` with `list: true`. Align the generated policy with this read operation.
3. In the controller apply `@Get()` and `@Endpoint("payment-history.list")`. Use `@CurrentActor()` to obtain the authenticated `Actor`. Accept only the numeric page and limit fields from `PageQueryDto` through a dedicated query DTO. Keep the owner out of the request. Use the generated DTO file as a starting point and group additional classes under `dto/`.
4. Inject `PrismaService` into the service. Fetch the page and total using the same owner predicate. Export only the service interface needed by other modules.

After creating the model, import `pagination`, `success` and the `Success` type from `src/common/http/response.ts`. Define `PaymentHistoryRow` as the public DTO with `id`, `amountMinor`, `currency` and an ISO string `createdAt`. Import `Actor` from `src/common/http/request-context.ts`. Add this service method using the injected `prisma` field.

```ts
async list(actor: Actor, page: number, limit: number): Promise<Success<PaymentHistoryRow[]>> {
  const where = { ownerId: actor.id };
  const [rows, total] = await this.prisma.$transaction([
    this.prisma.paymentHistory.findMany({
      where,
      select: { id: true, amountMinor: true, currency: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    this.prisma.paymentHistory.count({ where }),
  ]);
  const data = rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() }));
  return success(data, pagination(page, limit, total));
}
```

## Verification

Run `npm run prisma:migrate:deploy` against the isolated fixture, then `npm run verify:template`. The contract check should find exactly one registered operation for the new handler. Inspect the generated OpenAPI list response and ensure it excludes `ownerId`.

Use `npm run test:database` in the full fixture. Add two owners with distinct synthetic histories and an account without the read permission. Test the same URL for each account. Expect 401 without a token, 403 without permission, and 200 with only the current owner's rows and total. Verify an empty page, tied timestamps, `limit=101` and a supplied `ownerId` query field. Reject the last two requests with 400. Repeat on each provider.

## Operations

Apply the reviewed additive migration before deploying the new API. Check `/health`, `/live` and `/ready`. For a failed request correlate request ID and endpoint ID with startup registry checks and database connectivity. Keep tokens, environment values and payment data out of logs. If release checks fail, return traffic to the previous compatible build, leave the table intact and review a forward correction separately.
