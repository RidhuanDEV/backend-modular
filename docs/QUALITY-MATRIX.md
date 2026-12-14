# Quality matrix and release verification

The package job builds the sources and checks the snapshots against the pinned submodules. It packs once, installs that archive and validates project metadata, guide links and code paths. The exact tested bytes become the cli-package artifact. The attempt-specific scaffold-quality artifact contains quality.json with the commit, version, SHA-512 integrity and expected feature sets. The job summary distinguishes scaffolding from live tests.

The registry supplies providers and limited selections. The stable presets contribute 42 cases. Five additional selections across two databases add ten cases. NestJS and Go use auth-rbac as their limited selection and only run it once per provider. The existing `cases` array keeps these 52 stable cases. The separate `rustCases` array (formerly `experimentalCases`) covers five Rust profiles on both providers. A scaffold pass records `runtime: NOT_RUN` until the isolated runner supplies independent results.

## Release checks

1. From a clean parent commit, regenerate snapshots from the checked-out submodules. Reject a diff, a development snapshot or a missing gitlink. The package job installs the packed archive, verifies the file inventory and compares the installed manifest hashes and source identities with the committed snapshots.
2. Preserve the quality JSON and the tarball together. The package job exposes the SHA-256 of the JSON and its attempt-specific artifact name. The JSON ties the package version, commit, eight sources and 62 scaffold results to the archive's SHA-512 integrity.
3. Only a full manual workflow on main with publication selected can reach the npm-release environment. Supply the reviewed archive's exact `sha512-...` value in `expected_integrity`. After the required jobs succeed, the publication job checks out that commit, verifies the evidence and checks the current main SHA again immediately before npm publish. It publishes the tested archive with provenance and lifecycle scripts disabled.
4. If main advances, verify the new commit and review the fresh evidence. A retry of a failed downstream job uses the artifact name returned by the package job. Never substitute a locally rebuilt tarball. The GitHub ref check and registry publication are separate operations, so a concurrent update after the last check is still possible.

## Post-publication verification

A successful publication starts `verify-published` on a fresh Linux runner with read access to the repository. The job uses Node 26.14.0 and the bundled npm. It needs no npm token or OIDC write permission. Publication runs have a separate concurrency group so a routine push cannot interrupt this check.

The verifier installs the exact version in an isolated temporary project with lifecycle scripts disabled. It requires the public npm registry, the expected latest tag and matching SHA-512 integrity in registry metadata and the installed lockfile. It reads verified DSSE bundles from [npm audit signatures](https://docs.npmjs.com/cli/v11/commands/npm-audit/#audit-signatures) to check the SLSA subject, repository, main ref, workflow path, commit, run ID and original publication attempt. A retry of only the verification job keeps that attempt ID.

The installed catalog and template manifests must match the Git pins for every backend. The verifier recomputes SHA-256 for each template file and rejects missing guides, unexpected entries and links. It also checks production dependencies with npm audit. The `published-evidence-<attempt>` artifact contains a compact JSON report. Raw signature bundles stay on the temporary runner.

### If verification fails

1. Check the exact version and publication run before retrying. The package may already be public. Avoid rerunning the publish job.
2. For transient registry delays, retry only the failed verification job after propagation. A later release moving latest will fail this check for the earlier release.
3. For an integrity, provenance or source mismatch, pause promotion and compare the package and scaffold evidence from the original attempt. Investigate before changing tags. A new package requires a new version and separate approval.
4. Review dependency findings against the resolved package versions. Preserve the audit result and address affected dependencies through the normal release process.

## Linux runtime preflight

Run the following commands from a trusted, built `create-ridhuan-backend` checkout inside the isolated Linux runner. Use the same environment as the corresponding matrix process. In particular, set `npm_execpath` to the absolute path of npm-cli.js and put the matching npm executable first on PATH. Each PATH entry must be absolute. Use the npm distribution with its bundled node-gyp. Set `GOTOOLCHAIN=local` for the Go checks.

Use a fresh, disposable directory owned by the run for `SCRATCH`. Both directory arguments must be absolute and resolved. `DB_TOOLS` is the root of the extracted Linux database packages containing `usr/lib/postgresql/18`, MySQL and Redis. Run each lane separately if its toolchains are provisioned on different runners.

```sh
set -euo pipefail
export TMPDIR="${SCRATCH:?}"
export GOTMPDIR="${SCRATCH:?}"
node scripts/preflight-runtime.mjs stable "${DB_TOOLS:?}" "${SCRATCH:?}" > "${SCRATCH:?}/stable-preflight.json"
node scripts/preflight-runtime.mjs rust "${DB_TOOLS:?}" "${SCRATCH:?}" > "${SCRATCH:?}/rust-preflight.json"
```

Keep these exports for the matrix itself. The stable check rejects a Go temporary directory outside the scratch tree. Check free space and user quotas separately, since the system temporary filesystem may have its own quota. Start a lane only after its command exits successfully. Each JSON receipt lists the runtime lane, Node and npm versions, frameworks and providers. Keep the receipt with that run's logs. A failed check exits nonzero. Review stderr privately before sharing diagnostics.

- Both lanes check database tools and required initialization files, verify npm selection and node-gyp, then exercise offline npm install, ci, run and pack in a new scratch subdirectory.
- The stable lane uses the CLI's manifest requirements for both providers, including PHP PDO drivers, Composer, Python, uv, Java and javac. It compiles and executes a Go program using the standard library and an ASP.NET Core application using the exact SDK from the manifest.
- The Rust lane checks rustc, the Cargo fmt and clippy subcommands, Python and Compose. It compiles and runs a small Rust executable.

The checks do not launch database servers, containers or application listeners. A successful check contributes zero runtime cases. Continue with the actual matrix below. Keep scratch outputs inside the run until evidence is collected, then retire them with the run.

## Verify a candidate

Use a clean checkout of the CI commit. Run npm ci and npm run build inside create-ridhuan-backend. Download the matching artifacts. Use an isolated runner to generate a fresh runtime report for the exact archive. Supply earlier attempts for the same package first, in chronological order.

```sh
node scripts/verify-runtime-evidence.mjs "$COMMIT" "$ARCHIVE" quality.json earlier.json final.json
```

For a combined report, append the Rust evidence from the same archive. The previous command remains valid with older stable-only reports.

```sh
node scripts/verify-runtime-evidence.mjs "$COMMIT" "$ARCHIVE" quality.json final.json --rust rust-evidence.json
```

The Rust report uses `run`, `integrity`, `servicesStopped`, the observed `storage`, `smtp` and `otlp` counters, and one passing row per provider and profile. Keep the original logs for diagnostics.

Omit earlier.json for a single attempt. Save the Markdown output only on success. The final attempt must cover every combination without duplicates. The verifier checks the package digest, feature selections, install, build, migration, health endpoints, guide files, code map, examples, worker and observer checks where applicable, closed ports and fixture teardown. A missing row in an earlier attempt appears as NOT_RUN. The verifier never combines partial runs to pass the final gate.

The runtime report is external evidence from the isolated test runner. Protect its origin and preserve the original JSON files. A matching checksum verifies package identity, not who ran the tests. The runtime verification command is separate from GitHub's consumer and Compose jobs. It does not trigger publication.

## Release evidence summary

Run from `create-ridhuan-backend` with the built catalog for the tested archive. Append `--json` to either runtime command for a versioned summary. The default remains Markdown. Save stdout only when the exit status is zero.

```sh
node scripts/verify-runtime-evidence.mjs "$COMMIT" "$ARCHIVE" quality.json earlier.json final.json \
  --rust rust-evidence.json --json
```

The summary contains SHA-512 digests of the archive and the original evidence files. Each stable attempt shows the number of planned rows that passed, failed or did not run. Supply distinct run IDs in timestamp order. If two runs started in the same second, supply the older one first. Only the last stable attempt and the optional Rust report contribute to `verifiedCases`. Keep setup failures without teardown evidence in the incident log. A missing Rust or publication report appears as `null`.

After publication, use a clean checkout of the release commit with its built catalog and committed snapshots. Obtain the publishing run ID and attempt from the approved GitHub Actions run, independently of the JSON report. A retried verification job can have a different attempt number.

```sh
node scripts/verify-runtime-evidence.mjs "$COMMIT" "$ARCHIVE" quality.json final.json \
  --rust rust-evidence.json --published published-evidence.json \
  --run "$PUBLISH_RUN_ID" --attempt "$PUBLISH_ATTEMPT" --json
```

This offline check requires all 62 cases, clean pinned sources and matching template inventory. It compares the publication report with the exact archive, release commit, package version, workflow URL, registry tag and all four verification results. Obtain the original reports from trusted storage. The command does not contact npm, authenticate the report producer or repeat signature verification. Preserve the job artifacts and original logs alongside the summary.

## Runtime diagnostics

The isolated Python runner can import `scripts/runtime_diagnostics.py` from the trusted checkout. Add the module to the runner's import path. Decorate the existing HTTP helper with `@trace_http`. Its first two arguments must be the origin and endpoint, and it must return a status and decoded body. Keep the existing request timeout of four seconds.

```python
from runtime_diagnostics import observe, trace_http, wait_ready

request = trace_http(request)
with observe(row):
    wait_ready(child, origin, request)
    check_health_and_features(origin, request)
```

Wrap the request helper once and enter a fresh observation scope per row. The example uses the runner's existing subprocess, HTTP helper and assertions. Save the row even on failure. Use a fixed failure label outside the scope and keep raw exceptions, credentials, request bodies and service logs out of shared reports.

The 90-second readiness loop checks the child before each attempt and sleeps 250 ms after a failed attempt. The final request can finish after the polling deadline. The row's `diagnostics` records attempts, elapsed milliseconds and retry counts by failure type or HTTP status. A child exit includes its exit code. `probeMs` spans the entire observation scope. `maxHttpMs` measures the slowest subsequent call through the decorated helper. Startup retries and later HTTP calls have separate counters. The last HTTP observation uses fixed route labels. Host load, when available, is one sample at scope exit.

For Rust, create an empty `scriptMs` dictionary per row. Wrap each subprocess call in `with script_timer(row["scriptMs"], name):` using `modules` for every row and `smoke` only for minimal profiles. Keep the original subprocess timeout and exit checks. These measurements include the entire script and cannot be compared directly with readiness latency.

```sh
node scripts/verify-runtime-evidence.mjs "$COMMIT" "$ARCHIVE" quality.json final.json \
  --rust rust-evidence.json --timings --json
```

Omit `--json` for Markdown tables. Omit `--timings` for legacy evidence. Timing checks apply only to the last stable attempt and the supplied Rust report. They add no cases and cannot turn a failed case into a pass. Keep the original reports for failure analysis. Compare runs with the same archive, profile, provider and resource allocation before drawing conclusions about regressions.

## JDBC diagnostics

The Spring Boot migration process has a 10-second default acquisition budget. HTTP, worker and seed retain 2 seconds. Compare a direct MySQL login with the same fixture through a loopback relay delaying the first two server responses by 1.5 seconds each. Verify failure with an explicit 2000 ms budget and success with the migration default. Keep the database, connector version and generated project constant. Distinguish a single socket read timeout from expiration of the overall login budget. Check host scheduling, database startup and TLS timings before attributing a slowdown to one of them.

## Rust Axum

Use the same packed CLI for both providers. Generate a fresh project and use a new disposable database for every row. Pass `--template rust --database <provider>` and the options below. Keep Cargo.lock intact. Confirm that the feature list in backend-template.json matches the routes in docs/openapi.json, the guidance in AGENTS.md, and the links in CLAUDE.md.

| Selection | Additional CLI flags | Check |
| --- | --- | --- |
| Minimal | None | Health, readiness, public catalog, migration replay, disabled login, SIGTERM |
| Auth and RBAC | `--preset auth-rbac` | Seed twice, login, rotation and replay, guarded cookies, role assignment and live revocation |
| Limited | `--features notifications --deployment microservice` | Automatic auth inclusion, recipient isolation, SSE, independent observer files |
| Full | `--preset full --deployment api-worker` | Local PNG, transactional audit, Redis, SMTP worker, OTLP and all identity checks |
| S3 | `--features uploads --storage s3` | Signed conditional PUT, content validation, owner-only metadata |

Run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` and `cargo build --locked`. Follow the generated guide for runtime settings. Run `scripts/smoke.py` on minimal and `scripts/modules.py` on each generated project with the compiled binary as the first argument. The latter requires RUST_DISPOSABLE_DB=yes and writes fixture data. Supply dedicated loopback receivers and throwaway credentials. Exercise SMTP delivery and OTLP explicitly, then verify delivery, trace receipt, audit rows, Redis keys, and closed ports independently.

These ten runtime cases supplement the stable matrix during development. The existing two minimal Rust CI smoke checks remain separate. Require the rust-portability job to verify the native Linux, Windows and macOS builds and run both Compose database stacks before promotion. A Compose config check or a Windows CLI check under Wine does not certify those runtimes.
