# Stage 6 · Quality matrix

The package job builds the sources and checks the snapshots against the pinned submodules. It packs once, installs that archive and validates project metadata, guide links and code paths. The exact tested bytes become the cli-package artifact. The attempt-specific scaffold-quality artifact contains quality.json with the commit, version, SHA-512 integrity and expected feature sets. The job summary distinguishes scaffolding from live tests.

The registry supplies providers and limited selections. The stable presets contribute 42 cases. Five additional selections across two databases add ten cases. NestJS and Go use auth-rbac as their limited selection and only run it once per provider. Rust has its own pilot job and two database checks.

## Verify a candidate

Use a clean checkout of the CI commit. Run npm ci and npm run build inside create-ridhuan-backend. Download the matching artifacts. Use an isolated runner to generate a fresh runtime report for the exact archive. Supply earlier attempts for the same package first, in chronological order.

```sh
node scripts/verify-runtime-evidence.mjs "$COMMIT" "$ARCHIVE" quality.json earlier.json final.json
```

Omit earlier.json for a single attempt. Save the Markdown output only on success. The final attempt must cover every combination without duplicates. The verifier checks the package digest, feature selections, install, build, migration, health endpoints, guide files, code map, examples, worker and observer checks where applicable, closed ports and fixture teardown. A missing row in an earlier attempt appears as NOT_RUN. The verifier never combines partial runs to pass the final gate.

The runtime report is external evidence from the isolated test runner. Protect its origin and preserve the original JSON files. A matching checksum verifies package identity, not who ran the tests. The runtime verification command is separate from GitHub's consumer and Compose jobs. It does not trigger publication.

## JDBC diagnostics

The Spring Boot migration process has a 10-second default acquisition budget. HTTP, worker and seed retain 2 seconds. Compare a direct MySQL login with the same fixture through a loopback relay delaying the first two server responses by 1.5 seconds each. Verify failure with an explicit 2000 ms budget and success with the migration default. Keep the database, connector version and generated project constant. Distinguish a single socket read timeout from expiration of the overall login budget. Check host scheduling, database startup and TLS timings before attributing a slowdown to one of them.
