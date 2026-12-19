# Rust developer guide

## Start

Follow the [README](../README.md) and [codebase map](../AGENTS.md#codebase-map). Use an isolated PostgreSQL or MySQL database. Apply migrations explicitly before starting the server. The manual listener defaults to loopback. Compose publishes only to host loopback. Use a new database volume for the first startup. The PostgreSQL initialization script creates the application role without superuser privileges. Changing environment variables does not rotate credentials on an existing volume.

## PaymentHistory walkthrough

Payment history is private. The default minimal profile has no identity middleware. Keep PaymentHistory disabled. A future implementation must derive the owner from the authenticated principal, filter by owner, bound pagination and test 401, 403 and cross-owner isolation.

For a runnable exercise, trace the public catalog. Start with a failing request in scripts/smoke.py. Add an item in a new numbered migration per provider and read it through Store::title. Bind the integer ID and retain the published filter. Confirm that a draft and a missing item both return 404. Update docs/openapi.json when changing the response.

## Verification

Run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` and `cargo build --locked`. With Python 3 and a fresh disposable database run `python3 scripts/smoke.py target/debug/modular-rust`. Repeat on both providers. This checks migration replay, HTTP responses, request IDs, method restrictions and graceful shutdown on Linux. In a generated project, use a fresh test database and run `RUST_DISPOSABLE_DB=yes python3 scripts/modules.py target/debug/modular-rust` to check the active modules. Supply isolated Redis settings for the Redis profile. Leave SMTP_PORT unset for disabled delivery or provide the port of a disposable loopback SMTP sink.

## Operations

GET /health and /live report process health. GET /ready queries the selected schema. Diagnose 503 through configuration and migration status. Keep connection details out of logs. For rollback, restore the prior binary and use a verified database backup for incompatible schema changes.

## Feature selection

Use `src/selection.rs` to check the active modules. The generator selects source, Cargo dependencies and migration SQL for this profile. Keep both provider histories aligned. Generate a sibling project to change the feature set.

<!-- @feature:auth:start -->
- **auth** src/identity.rs validates credentials, verifies access tokens and rotates refresh families. Set JWT_SECRET to at least 32 random bytes. Use the seed command with ADMIN_EMAIL and a random ADMIN_PASSWORD of at least 20 bytes before opening registration. Login returns token and refreshToken. Send X-Requested-With: XMLHttpRequest to select the Secure, HttpOnly cookie and send the same header with an empty JSON object on refresh or logout.
<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->
- **rbac** src/identity.rs reads active users and checks the admin role on each privileged request. src/roles.rs manages custom roles and live grants. Built-in admin and user roles cannot be modified. The seed command is the only way to create an administrator. Assign roles.read or notifications.send to a custom role, then assign that role to a member. An empty permissionIds list revokes all grants. Administrators can list users with GET /api/users?page=1&limit=10&search=text.
<!-- @feature:rbac:end -->
<!-- @feature:audit:start -->
- **audit** src/modules.rs inserts activity_logs in the same transaction as the mutation. Never record credentials.
<!-- @feature:audit:end -->
<!-- @feature:redis:start -->
- **redis** src/runtime.rs requires REDIS_URL and an isolated REDIS_NAMESPACE. The quota uses the socket peer (120 API requests per minute). Published catalog entries expire after 15 seconds.
<!-- @feature:redis:end -->
<!-- @feature:uploads:start -->
- **uploads** src/files.rs decodes single PNG files up to 1 MiB using the selected local or S3 adapter. Choose an existing, dedicated, unlinked UPLOAD_DIR or configure S3 per GETTING-STARTED.md. Only owners see completed metadata. The reservation and validated bytes commit together. After 60 seconds, run `cargo run --locked -- recover-uploads` or `docker compose run --rm api recover-uploads`. Each run processes up to 100 due rows. A missing object is created conditionally. An exact match completes the reservation. A different object is never overwritten. Conflicts retain the payload and wait five minutes before another attempt. A nonzero exit also reports legacy reservations without a payload. Verify those against a trusted backup manually. Monitor pending_uploads for age and volume and protect database backups as private file storage.
<!-- @feature:uploads:end -->
<!-- @feature:notifications:start -->
- **notifications** src/messages.rs accepts admin notifications and streams the latest 100 messages to the authenticated owner. PATCH /api/notifications/{id}/read keeps the first read time. Use Bearer authorization with streaming fetch. Connections are limited to four per owner and 64 per instance.
<!-- @feature:notifications:end -->
<!-- @feature:email-worker:start -->
- **email-worker** src/mail.rs claims jobs with a 60-second lease. Run cargo run --locked -- worker separately. SMTP_ENABLED defaults to false and marks deliveries FAILED. Set SMTP_ENABLED=true, SMTP_FROM, SMTP_HOST and SMTP_SINK for testing. Only a loopback sink accepts SMTP_PORT without TLS. Otherwise provide SMTP_USER and SMTP_PASSWORD for STARTTLS. APP_ENV=production sends to the real recipient. Delivery is at least once.
<!-- @feature:email-worker:end -->
<!-- @feature:otel:start -->
- **otel** src/runtime.rs exports HTTP spans when OTEL_ENABLED=true and OTEL_EXPORTER_OTLP_ENDPOINT points to an OTLP HTTP collector.
<!-- @feature:otel:end -->
