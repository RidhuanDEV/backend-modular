# Rust developer guide

## Start

Follow the [README](../README.md) and [codebase map](../AGENTS.md#codebase-map). Use an isolated PostgreSQL or MySQL database. Apply migrations explicitly before starting the server. The HTTP listener is local only.

## PaymentHistory walkthrough

Payment history is private. This pilot has no identity or permission middleware. Keep PaymentHistory disabled. A future implementation must derive the owner from the authenticated principal, filter by owner, bound pagination and test 401, 403 and cross-owner isolation.

For a runnable exercise, trace the public catalog. Start with a failing request in scripts/smoke.py. Add an item in a new numbered migration per provider and read it through Store::title. Bind the integer ID and retain the published filter. Confirm that a draft and a missing item both return 404. Update docs/openapi.json when changing the response.

## Verification

Run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` and `cargo build --locked`. With Python 3 and a fresh disposable database run `python3 scripts/smoke.py target/debug/modular-rust`. Repeat on both providers. This checks migration replay, HTTP responses, request IDs, method restrictions and graceful shutdown on Linux.

## Operations

GET /health and /live report process health. GET /ready queries the selected schema. Diagnose 503 through configuration and migration status. Keep connection details out of logs. For rollback, restore the prior binary and use a verified database backup for incompatible schema changes.
