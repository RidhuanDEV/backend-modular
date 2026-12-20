# Modular Rust

A minimal public catalog for PostgreSQL and MySQL. Install Rust 1.100.1, Cargo and a C toolchain. Export DB_PROVIDER (postgresql or mysql) and DATABASE_URL for a fresh disposable database of the same type. Use environment variables for credentials. The application does not load .env files.

Run `cargo run --locked -- migrate` and then `cargo run --locked`. Check GET /ready and GET /api/catalog/1 on loopback at APP_PORT (default 8080). Stop with Ctrl+C.

Read the [guide](docs/GUIDEBOOK.md), [module exercise](docs/GUIDEBOOK.md#paymenthistory-walkthrough), [architecture](docs/ARCHITECTURE.md), [API overview](docs/API.md), [OpenAPI contract](docs/openapi.json) and [design decision](docs/ADR-001.md). The source checkout defaults to minimal. Maintainers updating dependencies must run `cargo fetch --locked` and `python3 scripts/lock_profiles.py <empty-scratch-directory>` in the source repository. Capture the JSON output as cargo-profiles.json and verify generated projects with Cargo offline. The generator checks the manifest and lock digest. Generated projects pin the selected features in src/selection.rs. Read the guide before enabling additional routes.
