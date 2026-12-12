# ASP.NET Core backend guidebook

## Start

Check the [README](../README.md) for prerequisites and the [codebase map](../AGENTS.md#codebase-map) for project boundaries. Start in the solution root. In generated projects, keep the existing `.env` and check `backend-template.json` for the database provider and available features. Use a disposable database. The launcher loads environment settings for the selected provider.

Restore dependencies with `dotnet restore --locked-mode` when the project has its complete set of dependency locks. For a generated feature subset whose locks were pruned, use `dotnet restore` on the first run.

```sh
dotnet build -c Release --no-restore -warnaserror
python3 scripts/run.py run --project tools/ModularBackend.Migrator
python3 scripts/run.py
```

On Windows replace `python3 scripts/run.py` with `pwsh -File scripts/run.ps1`. For an authenticated project, run the seeder described in the README between migration and startup. Stop the API with Ctrl+C.

## PaymentHistory walkthrough

This is a new read-only feature to implement manually. Use a project with `auth` and `rbac`. If the current project is minimal, practice in a separate auth-rbac project. Follow the [native module guide](ADDING-MODULES.md) for the existing project reference direction.

**Contract.** Add `GET /api/payment-history` with operation ID `paymentHistory.list`. Return up to 100 of the caller's most recent synthetic entries. Allow only a `limit` query parameter, default 20. Validate the range 1–100 and reject owner selectors. Keep the public DTO free of user IDs and payment credentials.

**Domain and application.** Introduce `PaymentHistoryEntry` in the Domain project with `Guid Id`, `Guid OwnerId`, a required synthetic `string Reference` and a UTC `DateTimeOffset CreatedAt`. Add this response record to Application's `Contracts.cs`.

```csharp
public sealed record PaymentHistoryItem(Guid Id, string Reference, DateTimeOffset CreatedAt);
```

In `Abstractions.cs` extend `IBackendStore` with the method signature below. In `BackendService`, take the owner ID from the authenticated `OperationContext.Actor`, reject a missing actor and pass the validated limit and request cancellation token through to the store.

**Persistence.** Add a `PaymentHistory` DbSet to `BackendDbContext`. Configure its primary key, user foreign key, explicit delete behavior, required fields and composite index on `(OwnerId, CreatedAt, Id)`. Implement this query inside `BackendStore` in the Infrastructure project.

```csharp
public async Task<IReadOnlyList<PaymentHistoryItem>> PaymentHistoryAsync(
    Guid ownerId, int limit, CancellationToken ct
) =>
    await db.PaymentHistory
        .AsNoTracking()
        .Where(entry => entry.OwnerId == ownerId)
        .OrderByDescending(entry => entry.CreatedAt)
        .ThenByDescending(entry => entry.Id)
        .Take(limit)
        .Select(entry => new PaymentHistoryItem(entry.Id, entry.Reference, entry.CreatedAt))
        .ToListAsync(ct);
```

Generate two migrations using the EF tool in `dotnet-tools.json`. Set the matching `Database__Provider` and `Database__ConnectionString` in the design process for each run. See the native guide for the project and startup-project arguments.

| Provider | Context | Output directory in Infrastructure |
|---|---|---|
| PostgreSQL | `BackendDbContext` | `Persistence/Migrations` |
| MySQL | `MySqlBackendDbContext` | `Persistence/MySqlMigrations` |

Review each migration and its model snapshot. Check `dotnet ef migrations has-pending-model-changes` for both contexts. Keep released migrations unchanged.

**HTTP and permission.** Add `PaymentHistoryController.cs` under the API project's `Controllers/`. Follow `UsersController` for `EndpointFilter.Context`, typed response metadata and the `Success<T>` envelope. Add `EndpointId.PaymentHistoryList` and the corresponding private GET policy to `EndpointRegistry.Defaults`. Match the action route exactly. Use `read_payment_history`, `RateLimitGroup.Internal`, `CacheMode.Off`, `AuditMode.None` and HTTP 200. Add the permission to the registry allowlist, `BackendService.SystemPermissions` and the Seeder's permission list. Review the admin grant and grant access to other roles explicitly. Every caller, including an admin, remains subject to the owner filter.

## Verification

```sh
dotnet build -c Release --no-restore -warnaserror
dotnet test tests/ModularBackend.UnitTests -c Release --no-build
dotnet test tests/ModularBackend.ContractTests -c Release --no-build
```

Inspect the OpenAPI output in `artifacts/openapi` for a single operation. Add service-backed tests on both providers, applying migrations and running the seed twice on each. With two users, interleave entries and include matching timestamps.

| Probe | Expected result |
|---|---|
| Anonymous caller, then authenticated caller without permission | 401, then 403 |
| Authorized owner with mixed data | 200 with only the caller's rows in stable order |
| Empty history, then invalid limits 0 and 101 | 200 with an empty list, then 400 for each invalid limit |
| Revoke permission and reuse the token | 403 on the next request |

## Operations

Check `/live` for process health, `/ready` for dependencies and `/health` for compatibility. Use the request ID to correlate logs without recording tokens or payment details. Before repeating the exercise, inspect both histories and existing endpoint IDs to avoid duplicate registrations or migrations. Roll back the API to its previous version if needed, keep the additive table and correct schema issues with a forward migration. See [operations](OPERATIONS.md).
