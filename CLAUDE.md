# CLAUDE.md

This file provides guidance to Claude Code and compatible AI agents working in `backend-modular`.

Read and follow [AGENTS.md](AGENTS.md) as the authoritative engineering contract for this repository.

## Quick Architecture Map

- `create-ridhuan-backend/` — npm CLI (`src/`, `scripts/prepare-templates.mjs`, bundled `templates/*`, verification suites).
- 8 framework source submodules:
  - `modular-express-typescript-starter-postgre/` (`express-typescript`)
  - `nestjs/` (`nestjs`)
  - `modular-golang/` (`golang`)
  - `modular-NET/` (`dotnet`)
  - `modular-fastapi/` (`fastapi`)
  - `modular-springboot/` (`springboot`)
  - `modular-laravel/` (`laravel`)
  - `modular-rust/` (`rust`)
- 3 frontend sources: `modular-react/`, `modular-vue/`, `modular-angular/`. `src/core/` must stay identical in all three.
- `docs/` — architecture, verification, and hardening documentation.
- `.github/workflows/cli-templates.yml` — CI packaging, consumer, macOS smoke, Compose, and release pipeline.

## Hard Rules

1. **Edit submodules, never `create-ridhuan-backend/templates/*` directly.** Regenerate snapshots via `npm --prefix create-ridhuan-backend run prepare:templates` and verify with `npm --prefix create-ridhuan-backend test`.
2. **Never commit, push, merge, rebase, bump package versions, or run `npm publish` without explicit maintainer approval.**
3. **Zero leaked secrets or personal paths.** Keep `.env` files ignored, use `CHANGE_ME_*` placeholders in `.env*.example`, use fail-closed `:?` vars in Compose, and never write local filesystem paths (`C:\...`, `D:\...`, `~/.claude/...`) into tracked files.
4. **Enforce all 12 engineering domains in [AGENTS.md](AGENTS.md):** security/ASVS, auth/RBAC, OpenAPI/API contracts, dual-DB PG/MySQL migrations, safe caching, durable outbox concurrency, bounded SSE realtime, CRLF-safe/sink-guarded email, hardened Docker/Compose, fail-fast structured-JSON bootstrap, and honest verification reporting.
5. **Follow each submodule's own `AGENTS.md` and `CLAUDE.md`** when working inside a specific framework repository.
