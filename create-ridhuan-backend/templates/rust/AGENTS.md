# Rust engineering contract

## Codebase Map

- `src/main.rs` validates settings and drains HTTP before closing the pool. The default bind address is 127.0.0.1. Containers can set APP_BIND to 0.0.0.0. Review the published host port separately.
- `src/lib.rs` owns the router, deadline, request ID and the `success`/`message` error body. Reuse `request_context`, `failure` and `unavailable`.
<!-- @feature:auth:start -->
- `src/access.rs` registers each route together with its access rule and loads the caller.
<!-- @feature:auth:end -->
- `src/store.rs` owns provider validation, typed pools and the published-only query.
- `migrations/postgresql/` and `migrations/mysql/` are independent append-only histories. `build.rs` invalidates embedded migrations.
- `src/docs.rs` serves the contract at `/docs`, off in production unless `DOCS_ENABLED=true`.
- `docs/openapi.json` owns the public contract. Give every operation a summary, a tag and a `default` error. `scripts/smoke.py` checks live HTTP against it.

## Module workflow

Use snake_case for files and functions and UpperCamelCase for types. Keep helpers private until two modules need them. Read the [PaymentHistory walkthrough](docs/GUIDEBOOK.md#paymenthistory-walkthrough). Read src/selection.rs before adding routes. Give every route an access rule. Keep private data off public routes. Bind SQL parameters and keep credentials out of logs. Run [verification](docs/GUIDEBOOK.md#verification) before pushing.

## Rust rules

Follow these in addition to the numbered sections.

- Keep `#![forbid(unsafe_code)]`. Do not use `unwrap` or `expect` outside tests. Return a `Failure` instead.
- Register routes only through `Routes::add` in `src/modules.rs`. An `Endpoint` cannot be built without an `Access` rule, so no route is open by accident.
- Take `user: User` in a handler that needs the caller. The extractor refuses the request when the route is registered as `Public`.
- Borrow first (`&str`, `&[T]`) and take ownership only to keep a value. Clone handles such as `Arc` and connections, not data.
- Never hold a `std::sync::Mutex` guard across `.await`. It can block the whole worker thread. Use `tokio::sync::Mutex` when the lock must cover an await, as `SharedRedis` does while it connects.
- A future stops at any `.await` when the client leaves. Keep related writes in one transaction, and read the response before the commit.
- Run CPU-heavy work, such as password hashing and image decoding, in `spawn_blocking` behind a semaphore.
- Derive request types with `#[serde(deny_unknown_fields)]` and check lengths in a `checked()` method.
- Write each query for both databases with the `database!` macro and bind every value.
- Use `tokio::time::timeout` on Redis and network calls, and call `SharedRedis::forget` after a failure.

## Feature selection

Use `src/selection.rs` to check the active modules. The generator selects source, Cargo dependencies and migration SQL for this profile. Keep both provider histories aligned. Generate a sibling project to change the feature set.

<!-- @feature:auth:start -->
- **auth** src/identity.rs validates credentials, verifies access tokens and rotates refresh families.
<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->
- **rbac** src/roles.rs manages roles and permissions, src/users.rs manages users. Every change to access follows src/privilege.rs: take `lock_access!` first, check that the actor holds what is handed out, and keep one active holder of every built-in permission. Grants live in the database. The admin role has no exemption.
<!-- @feature:rbac:end -->
<!-- @feature:audit:start -->
- **audit** src/modules.rs inserts activity_logs in the same transaction as the mutation.
<!-- @feature:audit:end -->
<!-- @feature:redis:start -->
- **redis** src/runtime.rs requires REDIS_URL and an isolated REDIS_NAMESPACE, and shares one connection. RATE_LIMIT_MAX (120 per minute and address) and TRUST_PROXY_HOPS (0) control the rate limit.
<!-- @feature:redis:end -->
<!-- @feature:auth && redis:start -->
- **access cache** src/cache.rs keeps the session, role and grants for at most ACCESS_CACHE_TTL_SECONDS (60 by default). Call `clear` after the commit of every change to them, including logout. Endpoints marked `.live()` always read the database. Mark every endpoint that changes access, moves money or cannot be undone.
<!-- @feature:auth && redis:end -->
<!-- @feature:uploads:start -->
- **uploads** src/files.rs checks one PNG, JPEG or PDF up to UPLOAD_MAX_BYTES (10 MiB by default). The database stages bytes in pending_uploads until the selected storage backend confirms the write. Run `recover-uploads` with the same storage settings to reconcile pending writes.
<!-- @feature:uploads:end -->
<!-- @feature:notifications:start -->
- **notifications** src/messages.rs sends notifications, records read times and streams new ones to their owner. Keep the recipient lock before the next `sequence`: the stream resumes by it.
<!-- @feature:notifications:end -->
<!-- @feature:email-worker:start -->
- **email-worker** src/mail.rs claims jobs with a 60-second lease.
<!-- @feature:email-worker:end -->
<!-- @feature:otel:start -->
- **otel** src/runtime.rs exports HTTP spans when OTEL_ENABLED=true and OTEL_EXPORTER_OTLP_ENDPOINT points to an OTLP HTTP collector.
<!-- @feature:otel:end -->
