# CLAUDE.md — Modular Go Backend

Use the [codebase map](AGENTS.md#codebase-map) to find module naming conventions, entry points, and reusable helpers.

Read [AGENTS.md](AGENTS.md) first; it defines the full engineering contract for this Go 1.27 + Chi + Huma v2 + sqlc + Goose backend.

## Key Directories

- `cmd/api/`, `cmd/migrate/`, `cmd/seed/`, `cmd/worker/`, `cmd/cleanup-uploads/` — Explicit runtime and operational entrypoints
- `internal/app/` — Concrete dependency wiring and graceful shutdown lifecycle
- `internal/httpapi/` — Huma v2 operations, typed transport DTOs, endpoint registry (`registry.go`), and contract/parity tests
- `internal/db/` — Separate Goose migrations (`migrations/`, `mysql/`), parameterized SQL (`queries/`), and generated `sqlc/` adapters
- `internal/<feature>/` — Domain use cases (`auth`, `user`, `role`, `permission`, `audit`, `notification`, `upload`, `cache`, `jobs`, `storage`)

## Verification Commands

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
