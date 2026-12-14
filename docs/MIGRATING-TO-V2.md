# Moving from 1.8.8 to 2.0.0

Pin `create-ridhuan-backend@2.0.0` in a separate directory. Keep the prior version pinned for existing builds until the migration passes review.

## Reconstruct the selection

1. Record the original project metadata, framework, database provider, selected features, runtime versions, port, deployment, storage, Redis and custom package or module names. Compare them with the code actually deployed.
2. Keep secrets outside the replay file. Save a known-good application artifact and verify that a database backup restores in isolation before applying any migration.
3. From a disposable directory with the candidate archive installed, preview the desired selection. Replace the example with the actual project choices. A preview writes no project or configuration.

```sh
cli=node_modules/create-ridhuan-backend/dist/bin/index.js
node "$cli" orders -t nestjs --features email-worker --deployment api-worker --dry-run --save-config
node "$cli" orders -t nestjs --features email-worker --deployment api-worker --yes --save-config --no-install
node "$cli" review --regenerate orders --dry-run
node "$cli" review --regenerate orders
node "$cli" another --config orders/ridhuan.config.json --no-install --yes
```

Older projects may have only `backend-template.json`. Reconstruct their choices with the first two commands in a separate directory. Only `ridhuan.config.json` is a replay input. Select Rust from the menu or use `--template rust`. The old `--experimental` invocation and saved Rust configurations still work. All previous framework names and aliases remain available. The catalog lists Rust in `frameworks` and keeps `experimental` empty. Quality reports use `rustCases` for its ten dedicated checks.

## Review and roll back

Regeneration requires a fresh sibling destination. It defers installation and leaves the source project alone. Choose another name if a failed run left partial files. Compare provider migrations, manifests, lockfiles, generated guides, routes, upload paths and API or worker entry points. Preserve custom modules. Reapply environment values separately and avoid port conflicts.

Test changes on a restored copy of the same database provider. Keep released migrations intact. Exercise login and refresh, role denial, upload recovery and worker retries when selected. Check readiness, shutdown and the generated guide links. Stop rollout on drift or failed checks. Restore the prior application only if it can read the upgraded schema. Otherwise follow the tested restore or forward-fix procedure with the database owner.

See the [registry handbook](FRAMEWORK-REGISTRY.md), [controls](CONTROLS-V2.md) and [Rust criteria](RUST-PROMOTION.md).
