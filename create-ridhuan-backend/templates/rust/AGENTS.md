# Rust engineering contract

## Codebase Map

- `src/main.rs` validates settings and drains HTTP before closing the pool. The default bind address is 127.0.0.1. Containers can set APP_BIND to 0.0.0.0. Review the published host port separately.
- `src/lib.rs` owns the router, deadline, request ID and the `success`/`message` error body. Reuse `request_context`, `failure` and `unavailable`.
- `src/store.rs` owns provider validation, typed pools and the published-only query.
- `migrations/postgresql/` and `migrations/mysql/` are independent append-only histories. `build.rs` invalidates embedded migrations.
- `docs/openapi.json` owns the public contract. `scripts/smoke.py` checks live HTTP against it.

## Module workflow

Use snake_case for files and functions and UpperCamelCase for types. Keep helpers private until two modules need them. Read the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough). Read src/selection.rs before adding routes. Require principal checks on private routes. Keep private data off public routes. Bind SQL parameters and keep credentials out of logs. Run [verification](docs/GUIDEBOOK.md#verification) before pushing.

## Feature selection

Use `src/selection.rs` to check the active modules. The generator selects source, Cargo dependencies and migration SQL for this profile. Keep both provider histories aligned. Generate a sibling project to change the feature set.

<!-- @feature:auth:start -->
- **auth** src/identity.rs validates credentials, verifies access tokens and rotates refresh families.
<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->
- **rbac** src/roles.rs manages custom roles, membership, the paginated user list and live permission checks. Reserve administrator creation for the seed command.
<!-- @feature:rbac:end -->
<!-- @feature:audit:start -->
- **audit** src/modules.rs inserts activity_logs in the same transaction as the mutation.
<!-- @feature:audit:end -->
<!-- @feature:redis:start -->
- **redis** src/runtime.rs requires REDIS_URL and an isolated REDIS_NAMESPACE.
<!-- @feature:redis:end -->
<!-- @feature:uploads:start -->
- **uploads** src/files.rs decodes one PNG up to 1 MiB. The database stages bytes in pending_uploads until the selected storage backend confirms the write. Run `recover-uploads` with the same storage settings to reconcile pending writes.
<!-- @feature:uploads:end -->
<!-- @feature:notifications:start -->
- **notifications** src/messages.rs accepts admin notifications, records read times and streams the latest 100 messages to the authenticated owner.
<!-- @feature:notifications:end -->
<!-- @feature:email-worker:start -->
- **email-worker** src/mail.rs claims jobs with a 60-second lease.
<!-- @feature:email-worker:end -->
<!-- @feature:otel:start -->
- **otel** src/runtime.rs exports HTTP spans when OTEL_ENABLED=true and OTEL_EXPORTER_OTLP_ENDPOINT points to an OTLP HTTP collector.
<!-- @feature:otel:end -->
