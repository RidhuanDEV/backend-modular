# Contributing to Backend Modular

Thank you for your interest in contributing to **`backend-modular`** and **`create-ridhuan-backend`**.

## Repository Model (Read First)

This repository coordinates **eight codebases**:

1. **`create-ridhuan-backend/`** — the npm CLI and its bundled template snapshots (`create-ridhuan-backend/templates/*`).
2. **Seven framework source repositories** mounted as Git submodules (`modular-express-typescript-starter-postgre`, `nestjs`, `modular-golang`, `modular-NET`, `modular-fastapi`, `modular-springboot`, `modular-laravel`).

> **Rule of Source of Truth:** Never hand-edit files inside `create-ridhuan-backend/templates/*`. Always make framework changes in the owning framework submodule first, verify them there, and then resynchronize snapshots via `npm --prefix create-ridhuan-backend run prepare:templates`.

## Setup

```sh
git clone --recurse-submodules https://github.com/RidhuanDEV/backend-modular.git
cd backend-modular
npm --prefix create-ridhuan-backend ci
```

If you cloned without `--recurse-submodules`, initialize them with:

```sh
git submodule update --init --recursive
```

## Development Workflow

1. Read [AGENTS.md](AGENTS.md) (and the owning submodule's `AGENTS.md`) before making changes.
2. Create a topic branch from `main`.
3. Keep changes minimal, reversible, and focused on a single concern. Remove any dead code introduced or exposed by your change.
4. Add targeted regression tests covering both the bug/feature and negative edge cases.
5. Never commit `.env` files, personal workstation paths, secrets, or generated scratch artifacts.

## Verification Before Opening a Pull Request

### CLI & Template Packaging

```sh
npm --prefix create-ridhuan-backend run build
npm --prefix create-ridhuan-backend test
npm --prefix create-ridhuan-backend run format:backends:check
```

When testing local uncommitted submodule changes before committing the submodule:

```sh
node create-ridhuan-backend/scripts/prepare-templates.mjs --allow-dirty
npm --prefix create-ridhuan-backend run build
npm --prefix create-ridhuan-backend test
```

Before opening a release-ready PR, commit the verified submodule change first, then run `npm --prefix create-ridhuan-backend run prepare:templates` (without `--allow-dirty`) so `template-manifest.json` records `"dirty": false` and the exact commit SHA.

### Dependency Updates

- Apply dependency upgrades inside the owning framework submodule (or `create-ridhuan-backend/` for CLI dependencies), verify native tests/typechecks/audits pass, and then resync `templates/*`.
- Do not blindly downgrade major versions to silence dev/CLI-only transitive advisories; document reachability analysis if an upstream fix is pending.

## Pull Request Expectations

- Fill out `.github/PULL_REQUEST_TEMPLATE.md` completely.
- List the exact verification commands run, their results, and any untested surfaces (e.g., live Docker Compose or DB engines not executed locally).
- Follow our [Code of Conduct](CODE_OF_CONDUCT.md) and report security vulnerabilities privately via [SECURITY.md](SECURITY.md).
