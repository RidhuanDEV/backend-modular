# CLAUDE.md — Go

Read the [engineering contract](AGENTS.md) before editing. Use its [codebase map](AGENTS.md#codebase-map) for names, entry points and reusable helpers. Follow the [module workflow](AGENTS.md#module-workflow) when extending a feature.

## Start

Use the [developer guide](docs/GUIDEBOOK.md) and [README](README.md) for setup. If `backend-template.json` exists, check its database and enabled features before choosing commands. Keep generated secrets private.

## Add a module

Start with the operation registry and handler, then follow the use case into provider queries. Reuse `Server.enforce`, `fault.UUID` and `Connection.Transaction`. Follow the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough) in an isolated project. Confirm the required features exist before wiring a private route.

## Verification Commands

Use the [verification checklist](docs/GUIDEBOOK.md#verification) for the example. These commands cover the full source checkout. On a reduced project, run only applicable checks and report any gaps.

```sh
make verify                   # gofmt check + go vet ./... + go test ./...
go test -race ./...           # race detector check (set DATABASE_URL/REDIS_URL for integration)
make sqlc                     # regenerate sqlc queries + DB instrumentation after SQL changes
```

## Top Non-Negotiables

- Keep `gofmt`, `go vet ./...`, and typed structs clean; avoid untyped `any` outside narrow decoding boundaries.
- Register every endpoint in `internal/httpapi/registry.go` with Huma v2 DTOs; reject unknown fields and never return raw DB rows or hashes.
- Use parameterized `sqlc` queries only, regenerate via `make sqlc`, and keep PostgreSQL and MySQL Goose histories independent.
- Commit required audit logs in the same SQL transaction as mutations; keep storage/SMTP/network I/O outside open DB transactions.
- Never edit released migrations, auto-migrate/seed on `cmd/api` startup, or run unrequested git mutations (`commit`/`push`/`reset`).
- Report readiness honestly (`IMPLEMENTED -> VERIFIED-LOCAL -> REVIEWED -> READY-TO-MERGE`) — skipped DB tests are `NOT_RUN`, not passes.

Before writing code, read the [Go rules](AGENTS.md#go-rules).
