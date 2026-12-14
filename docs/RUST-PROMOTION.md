# Rust promotion checklist

Rust is stable from 2.0.0. Use `--template rust` or the eighth menu entry. The legacy flag remains supported. The 52 shared checks and ten dedicated Rust checks use the same archive. A successful build alone cannot establish runtime parity.

## Stage 17 evidence

Use the same candidate package across all checks. Preserve its SHA-512 integrity, the parent commit, the Rust gitlink, the attempt-specific quality report, and the workflow run URL. The [runtime matrix](QUALITY-MATRIX.md#rust-axum) defines the profiles and feature-specific assertions.

| Check | Required evidence |
| --- | --- |
| Source | The Rust repository's locked fmt, Clippy, test, build and PostgreSQL/MySQL smoke job passes at the pinned gitlink. |
| Installed package | The parent `rust-runtime` job installs the tested archive, compares both minimal provider projects and executes both database smoke tests. |
| Native portability | The parent `rust-portability` job verifies the quality report and archive checksums on Linux, Windows and macOS. Each runner generates all ten variants, replays saved configuration into new directories and compares the Cargo manifest, lockfile, project metadata, selected features and Compose file. Each generated project passes fmt, locked Clippy, tests and a locked binary build. |
| Compose | On Linux, use a full API and worker stack for each database. Capture successful migration, HTTP 200 on readiness, health and liveness, the in-container readiness command, a running worker, the recovery command and project teardown. Configuration validation alone leaves this check open. |
| Isolated runtime | Verify all ten Rust cases with the same tarball as the stable matrix. Include S3, telemetry, SMTP, revocation, worker and upload recovery checks. Preserve the report and teardown evidence. |

Use the [parent workflow](../.github/workflows/cli-templates.yml) job summaries to identify the exact native profile or Compose stack that stopped. Retain failures when retrying. A skipped job, a simulated OS or an inaccessible container engine leaves the corresponding gate open. Keep the failed profile's package identity and sanitized logs with the evidence.

## Promotion decision

The [stage 19 workflow](https://github.com/RidhuanDEV/backend-modular/actions/runs/49216746915) passed native checks on Linux, Windows and macOS, and Compose with both providers. The matching isolated package passed 52 shared and ten Rust runtime checks. Windows and macOS evidence covers native builds and tests. Linux supplies the database and container evidence.

Keep all gates enabled for 2.0.0. See the [dependency review](DEPENDENCY-REVIEW-V2.md) for the remaining maintenance notice.
