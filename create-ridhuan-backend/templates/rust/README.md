# Modular Rust (experimental)

A minimal public catalog for PostgreSQL and MySQL. Install Rust 1.100.1, Cargo and a C toolchain. Export DB_PROVIDER (postgresql or mysql) and DATABASE_URL for a fresh disposable database of the same type. Use environment variables for credentials. The application does not load .env files.

Run `cargo run --locked -- migrate` and then `cargo run --locked`. Check GET /ready and GET /api/catalog/1 on loopback at APP_PORT (default 8080). Stop with Ctrl+C.

Read the [guide](docs/GUIDEBOOK.md), [module exercise](docs/GUIDEBOOK.md#paymenthistory-walkthrough), [OpenAPI contract](docs/openapi.json) and [design decision](docs/ADR-001.md). Only the minimal profile is supported.
