## Summary

<!-- Describe what changed and why. -->

## Scope

- [ ] `create-ridhuan-backend` CLI
- [ ] Submodule update + `prepare:templates` snapshot sync
- [ ] Documentation / OSS governance / CI

## Security & Architecture Checklist (`AGENTS.md`)

- [ ] Framework changes were authored in the owning submodule first (no direct hand-edits to `create-ridhuan-backend/templates/*`)
- [ ] No secrets, `.env` files, personal workstation paths, or dead code introduced
- [ ] Both PostgreSQL and MySQL compatibility preserved (no released migrations rewritten)
- [ ] OpenAPI / endpoint contracts and response DTOs stay synchronized

## Verification Evidence

```sh
# Paste exact verification commands and exit status here
```

- **Readiness level:** `IMPLEMENTED` / `VERIFIED-LOCAL` / `REVIEWED` / `READY-TO-MERGE`
- **Untested surfaces:** <!-- Explicitly list anything not run locally (e.g., Docker Compose, MySQL, JDK 25) -->
