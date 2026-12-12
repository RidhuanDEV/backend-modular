# Go backend guidebook

## Start

Use the [README](../README.md) for prerequisites and the [codebase map](../AGENTS.md#codebase-map) for package names and helpers. Run commands from the project root. In a generated project, keep the existing `.env` and check `backend-template.json` for the selected database and features. Use a disposable database with synthetic records. Set `GOWORK=off` if an unrelated parent workspace interferes.

```sh
go mod download
go run ./cmd/migrate
go run ./cmd/api
```

Stop the API with Ctrl+C before changing the schema. For a project with authentication, follow the README seed instructions after migration. Keep credentials out of logs and version control.

## PaymentHistory walkthrough

This exercise adds a private read operation by hand. Use a project with both `auth` and `rbac`. In a minimal project, stop before wiring the route and use a separate auth-rbac project for the exercise. The [native module guide](module-guide.md) explains the package boundaries.

**Contract.** Add `GET /api/payment-history` with operation ID `paymentHistory.list`. Return the latest 1–100 entries for the authenticated owner, defaulting to 20. Accept only `limit`. Reject owner selectors and unknown fields. Return a typed success envelope containing an empty list when the owner has no rows.

**Schema.** Add a new numbered Goose migration with Up and Down sections in each provider directory. Create `payment_history` with a primary key `id`, required `owner_id` matching the user key, a synthetic public `reference` and a UTC `created_at`. Index `(owner_id, created_at, id)`. Match the existing provider types and time precision. Never change a released migration.

| Provider | Migration directory | sqlc query file to add |
|---|---|---|
| PostgreSQL | `internal/db/migrations/` | `internal/db/queries/payment_history.sql` |
| MySQL | `internal/db/mysql/migrations/` | `internal/db/mysql/queries/payment_history.sql` |

Use this PostgreSQL query. For MySQL replace the two numbered parameters with positional `?` placeholders in the same order.

```sql
-- name: ListPaymentHistory :many
SELECT id, reference, created_at
FROM payment_history
WHERE owner_id = $1
ORDER BY created_at DESC, id DESC
LIMIT $2;
```

Run `make sqlc` from the root. Inspect both generated signatures. Implement the MySQL conversion in `internal/db/mysql_adapter.go` so `mysqlQueries` continues to satisfy `sqlc.Querier`. Keep generated files under sqlc ownership.

**Service.** Create `internal/paymenthistory/service.go`. Give `List` a context, verified owner ID and validated limit. Pass the request context to the query, map failures through `fault.DB` and project rows to a public DTO. Wire the service through `internal/app/services.go`. The package must remain independent of HTTP.

**Policy.** Add this element to `Definitions` in `internal/httpapi/registry.go`.

```go
{
    ID: "paymentHistory.list", Method: "GET", Path: "/api/payment-history",
    Module: "paymentHistory", Summary: "List my payment history",
    Permission: "read_payment_history", Public: false, Status: 200,
    Audit: AuditNone, AuditCapability: AuditRead, Cache: CacheOff, Rate: RateInternal,
},
```

Protect the new permission alongside the system permissions in `internal/role/privilege.go` and seed it in `cmd/seed/main.go`. Check the admin grant and grant other roles explicitly. Mount the handler from `Server.mount` in `internal/httpapi/routes.go` using `register`. The registration middleware loads the actor and checks permission. Reject a missing actor before passing `actor.ID` to the service. Keep the SQL owner predicate even for admins.

## Verification

```sh
make format-check
go vet ./...
go test ./...
```

Add `service_test.go` and HTTP integration tests. Repeat migration, seed and HTTP checks on separate PostgreSQL and MySQL fixtures. Run the seed twice and verify one permission. With docs enabled locally, confirm the operation appears once in `/docs/openapi.json`.

| Probe | Expected result |
|---|---|
| Anonymous request, then authenticated user without permission | 401, then 403 |
| Two owners with interleaved records and tied timestamps | 200 with only the caller's rows in deterministic order |
| Empty history, then limits 0 and 101 | 200 with an empty list, then 400 for each invalid limit |
| Revoke access and repeat with the same token | 403 on the next request |

## Operations

Check `/live` for process health, `/ready` for dependencies and `/health` for compatibility. Trace failures by request ID without logging bearer tokens or histories. Before repeating the exercise, check existing migration numbers and registry IDs. Reuse existing files and review the sqlc diff. If rollout fails, route traffic to the prior application version, retain the additive table and correct the schema through a new migration. See [operations](OPERATIONS.md).
