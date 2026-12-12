# Rust pilot engineering contract

## Codebase Map

- `src/main.rs` validates settings, binds loopback and drains HTTP before closing the pool.
- `src/lib.rs` owns the router, deadline and request ID. Reuse `request_context` and `unavailable`.
- `src/store.rs` owns provider validation, typed pools and the published-only query.
- `migrations/postgresql/` and `migrations/mysql/` are independent append-only histories. `build.rs` invalidates embedded migrations.
- `docs/openapi.json` owns the public contract. `scripts/smoke.py` checks live HTTP against it.

## Module workflow

Use snake_case for files and functions and UpperCamelCase for types. Keep helpers private until two modules need them. Read the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough). This minimal server has no authentication or role checks. Keep private data off public routes. Bind SQL parameters and keep credentials out of logs. Run [verification](docs/GUIDEBOOK.md#verification) before pushing.
