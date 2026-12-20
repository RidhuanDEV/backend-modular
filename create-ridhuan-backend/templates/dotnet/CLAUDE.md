# CLAUDE.md — ASP.NET Core

Read the [engineering contract](AGENTS.md) before editing. Use its [codebase map](AGENTS.md#codebase-map) for names, entry points and reusable helpers. Follow the [module workflow](AGENTS.md#module-workflow) when extending a feature.

## Start

Use the [developer guide](docs/GUIDEBOOK.md) and [README](README.md) for setup. If `backend-template.json` exists, check its database and enabled features before choosing commands. Keep generated secrets private.

## Add a module

Trace the endpoint attribute, controller, application port and provider adapter. Reuse `EndpointRegistry` and pass `CancellationToken` through async calls. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project. Confirm the required features exist before wiring a private route.

## Verification Commands

Use the [verification checklist](docs/GUIDEBOOK.md#verification) for the example. These commands cover the full source checkout. On a reduced project, run only applicable checks and report any gaps.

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
4. Enforce database-backed RBAC with the cleared-on-change access cache, pinned JWT algorithms + `token_use`, rotating refresh tokens with family revocation, and `Docs__Enabled=false` in `Production`.
5. Keep Git read-only unless explicitly instructed; tear down only owned test fixtures in `finally`; report honest readiness tiers and untested surfaces.

Before writing code, read the [C# and .NET rules](AGENTS.md#c-and-net-rules).
