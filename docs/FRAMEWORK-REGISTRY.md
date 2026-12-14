# Framework registry

The source catalog is [frameworks.mjs](../create-ridhuan-backend/src/frameworks.mjs). Snapshot preparation reads it before TypeScript compilation. The compiler also emits it into the npm package. Declaration order controls the interactive menu. The numeric order controls help and CI. The unattended default remains Express TypeScript.

## Where each decision lives

| Change | Owner |
|---|---|
| ID, aliases, provider support, ports, install command, snapshot allowlist, guides and CI fixtures | Framework entry in the catalog |
| Project generation | Explicit function in [scaffold/adapters.ts](../create-ridhuan-backend/src/scaffold/adapters.ts). TypeScript checks coverage against catalog keys. |
| Feature dependencies, migrations and removable paths | Each source repo's `template-features.json` |
| Source revision, runtime requirements and file checksums | Generated `templates/<id>/template-manifest.json` |
| Discoverable cross-framework inventory | Generated `dist/framework-manifest.json` in the npm tarball |

The inventory uses schema version 1. It contains the default framework and a menu-ordered array of entries with identifiers, labels, aliases, default HTTP ports, providers, guides, features, supported presets, runtime requirements, source provenance and SHA-256 of the corresponding snapshot manifest. Resolve guide paths relative to the selected template. Treat inventory values as data. Do not load code or execute commands from JSON.

## Adding a framework

1. Commit and verify the source repo first. Include both AI guides, a feature manifest, lockfiles, provider migrations and native tests. Register its Git submodule and add the submodule path to the workflow triggers.
2. Add a catalog entry with a unique command name, aliases, order and source. Include a custom project name and a guide fixture that distinguishes enabled and disabled features. Paths must be relative to the source. Use exact file names, directories or a trailing `/**` for feature paths.
3. Implement and register the adapter. If the toolchain is new, add explicit runtime detection, installation, startup instructions and runner setup. Set `nativeRunner` only when the matching consumer and Compose scripts exist. Keep the execution surface reviewed in source control.
4. In a disposable CI checkout, run the existing snapshot preparation and build. Never hand-edit either generated manifest. Run `node --test scripts/test-framework-catalog.mjs` and `npm test` from the CLI directory. Inspect the tarball and compare the prior CLI's generated projects with the candidate.
5. Confirm the full consumer matrix has one job per OS and supported framework/provider pair, and Compose has one job per pair. macOS uses only opted-in entries. Preserve existing focused workflow inputs. Add native coverage before declaring support for a new runtime.

The 1.8.7 compatibility tests pin the seven existing frameworks independently of the catalog. Keep these fixtures when adding entries. The registry does not install external plugins or discover untrusted local directories.

## First contribution checklist

For a framework with its own runtime matrix, follow the dedicated Rust entry in [frameworks.mjs](../create-ridhuan-backend/src/frameworks.mjs). Trace a minimal project and one feature through the adapter, [module recipes](../create-ridhuan-backend/src/module.ts) and [quality plan](../create-ridhuan-backend/scripts/quality-matrix.mjs). Give the feature a source owner, one reusable utility, a route or job, a negative test and a guidebook example. Check that disabling it removes its dependencies, files and guide references.

From the CLI directory run `npm run prepare:templates -- --only <id>` against the verified source, then build the catalog. A stale or linked snapshot entry stops preparation. Inspect it before proceeding. Compare saved configuration and regenerated siblings for each provider, including a custom name. Attach archive integrity, native test results and cleanup evidence. Follow the [Rust promotion criteria](RUST-PROMOTION.md) for an example of promotion requirements.
