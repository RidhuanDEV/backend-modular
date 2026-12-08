# CLAUDE.md — Modular .NET Backend

Use the [codebase map](AGENTS.md#codebase-map) to find module naming conventions, entry points, and reusable helpers.

Follow [AGENTS.md](AGENTS.md) for the complete engineering, security, database, caching, concurrency, SSE, email, and container contract.

## Key Directories

- `src/ModularBackend.Domain/` — Pure domain entities (zero framework/infrastructure dependencies)
- `src/ModularBackend.Application/` — Use cases, DTO contracts, and explicit ports
- `src/ModularBackend.Infrastructure/` — EF Core (`Persistence/Migrations`, `Persistence/MySqlMigrations`), Redis, MailKit, S3, OTel
- `src/ModularBackend.Api/` — Controllers, middleware, OpenAPI setup, and DI composition
- `tools/` — Explicit CLI runners (`Migrator`, `Seeder`, `Worker`, `UploadCleanup`, `Initializer`)
- `tests/` — `ModularBackend.UnitTests`, `ModularBackend.ContractTests`, `ModularBackend.IntegrationTests`
- `contracts/`, `artifacts/openapi/`, `docs/` — Endpoint registry, build-exported OpenAPI specs, and guides

## Verification Commands

```sh
dotnet restore --locked-mode
dotnet build -c Release --no-restore -warnaserror
dotnet tool restore --tool-manifest dotnet-tools.json && dotnet tool run csharpier check src tests tools
dotnet test tests/ModularBackend.UnitTests -c Release --no-build
dotnet test tests/ModularBackend.ContractTests -c Release --no-build
dotnet list package --vulnerable --include-transitive
```

## Top Non-Negotiables

1. Keep `<Nullable>enable</Nullable>` and `-warnaserror`; no `dynamic`, `!` suppression hacks, blocking async, or raw EF entity responses.
2. Never auto-migrate or seed on API startup; preserve independent PostgreSQL and MySQL migration histories and never edit released migrations.
3. Commit required audit logs in the same DB transaction as mutations; keep SMTP/S3/network I/O outside DB transactions.
4. Enforce live-DB RBAC, pinned JWT algorithms + `token_use`, rotating refresh tokens with family revocation, and `Docs__Enabled=false` in `Production`.
5. Keep Git read-only unless explicitly instructed; tear down only owned test fixtures in `finally`; report honest readiness tiers and untested surfaces.
