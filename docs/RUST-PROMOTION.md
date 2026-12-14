# Rust promotion checklist

Rust remains opt-in through `--experimental --template rust`. Keep the seven default menu entries, the existing 52-case report and the separate ten Rust cases until the promotion decision. A successful build alone cannot establish runtime parity.

## Stage 17 evidence

Use the same candidate package across all checks. Preserve its SHA-512 integrity, the parent commit, the Rust gitlink, the attempt-specific quality report, and the workflow run URL. The [runtime matrix](QUALITY-MATRIX.md#rust-pilot) defines the profiles and feature-specific assertions.

| Check | Required evidence |
| --- | --- |
| Source | The Rust repository's locked fmt, Clippy, test, build and PostgreSQL/MySQL smoke job passes at the pinned gitlink. |
| Installed package | The parent `rust-pilot` job installs the tested archive, compares both minimal provider projects and executes both database smoke tests. |
| Native portability | The parent `rust-portability` job verifies the quality report and archive checksums on Linux, Windows and macOS. Each runner generates all ten variants, replays saved configuration into new directories and compares the Cargo manifest, lockfile, project metadata, selected features and Compose file. Each generated project passes fmt, locked Clippy, tests and a locked binary build. |
| Compose | On Linux, use a full API and worker stack for each database. Capture successful migration, HTTP 200 on readiness, health and liveness, the in-container readiness command, a running worker, the recovery command and project teardown. Configuration validation alone leaves this check open. |
| Isolated runtime | Verify all ten Rust cases with the same tarball as the stable matrix. Include S3, telemetry, SMTP, revocation, worker and upload recovery checks. Preserve the report and teardown evidence. |

Use the [parent workflow](../.github/workflows/cli-templates.yml) job summaries to identify the exact native profile or Compose stack that stopped. Retain failures when retrying. A skipped job, a simulated OS or an inaccessible container engine leaves the corresponding gate open. Keep the failed profile's package identity and sanitized logs with the evidence.

## Stage 19 decision

Run the full workflow against the candidate commit after the source repositories and snapshots are synchronized. Check each native runner's ten profile entries and the two Linux Compose entries. Review the isolated runtime report separately. Do not infer that database-backed smoke tests ran on the Windows or macOS runners.

If all checks pass, review the registry, prompt order, compatibility fixtures, runtime report schema and documentation together before changing the default menu. Preserve the old experimental invocation and existing saved configurations. Test the resulting package again because promotion changes its bytes. Keep Rust opt-in when any required result is missing or a regression remains unresolved.
