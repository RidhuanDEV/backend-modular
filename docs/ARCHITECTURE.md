# Architecture — Backend Modular

`backend-modular` provides seven stable backend templates and one experimental Rust template behind one npm CLI (**`create-ridhuan-backend`**), each supporting **PostgreSQL** and **MySQL** in both **Docker** and **manual** run modes.

## High-Level Topology

```mermaid
flowchart LR
  subgraph Sources["8 Framework Submodules (Source of Truth)"]
    EX["express-typescript"]
    NJ["nestjs"]
    GO["golang"]
    DN["dotnet"]
    FA["fastapi"]
    SB["springboot"]
    LV["laravel"]
    RS["rust (experimental)"]
  end

  PREP["prepare-templates.mjs\n(allowlist + LF normalize + SHA-256 manifest)"]
  TPL["create-ridhuan-backend/templates/*\n(bundled snapshots)"]
  CLI["create-ridhuan-backend CLI\n(CSPRNG secrets + env/DB/mode scaffold)"]
  OUT["Generated Project\n(1 selected stack + GETTING-STARTED.md +\nAGENTS.md + CLAUDE.md + SECURITY.md)"]

  Sources --> PREP --> TPL --> CLI --> OUT
```

## Shared Domain & Runtime Architecture

Every generated backend shares the same functional modules and operational boundaries using stack-idiomatic patterns:

| Layer | Responsibility | Key Invariants |
| --- | --- | --- |
| **HTTP Edge & Policy Layer** | Request ID propagation, CORS allowlist, security headers + CSP, per-IP/per-account rate limiting, endpoint policy registry, OpenAPI `/docs` gating | Unknown fields rejected; `DOCS_ENABLED=false` blocks `/docs` and `/docs/specs/*` in production |
| **Auth & RBAC (`auth`, `users`, `roles`, `permissions`)** | Password hashing (Argon2id / bcrypt / PBKDF2), timing-safe login, pinned-alg access JWT (`token_use`), rotating refresh token families, optional `HttpOnly`/`Secure` cookie + `X-Requested-With` CSRF, live-DB RBAC | Anti-privilege-escalation; no active system permission left holderless; role/user deletion revokes refresh families |
| **Transactional Domain & Audit** | Business mutations + immutable `activity_logs` | Required audit logs commit in the **same DB transaction** as mutations; storage/SMTP/network I/O runs outside open DB transactions |
| **Database & Migrations** | Independent PostgreSQL and MySQL migration histories | Zero SQLite fallback; API startup never auto-migrates or auto-seeds; explicit `migrate` and `seed` entrypoints |
| **Caching (Optional Redis)** | Read response caching + shared rate-limit store | Keys include route path (`{id}`), query string, principal/scope, and generation; re-check authz and apply security headers on cache hits |
| **Uploads (`uploads`)** | Local disk or S3/MinIO object storage | Magic-byte + MIME verification, canonical path containment, `Content-Disposition: attachment`, orphan cleanup job |
| **Notifications, SSE & Email Worker** | Persisted notifications, SSE stream (`/api/notifications/stream`), transactional `email_jobs` outbox | `X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`, per-user & per-instance SSE caps, `SKIP LOCKED` worker leases, full-jitter backoff, CRLF validation, non-prod email sink guard |
| **Observability & Operations** | Structured JSON stdout/stderr logs with recursive secret/PII redaction, `/health`, `/live`, `/ready`, graceful `SIGTERM` | Non-root Dockerfiles, fail-closed `:?` Compose credentials, `mem_limit`, `json-file` log rotation |

## Verification Pipeline

1. **Per-Submodule Quality Gates:** native strict compiler/static analyzer (`tsc`, `pyright`, `go vet`, `dotnet build -warnaserror`, `phpstan` level max, Maven/Spotless), unit/contract tests, and dependency vulnerability audits.
2. **CLI Packaging Gate (`create-ridhuan-backend`):** `prepare:templates` verifies clean committed submodule provenance, writes SHA-256 `template-manifest.json`, validates Compose `./scripts/*` mounts, and `verify-cli.mjs` tests **52 stable and 10 experimental scaffold cases** across both databases.
3. **CI Matrix (`.github/workflows/cli-templates.yml`):** snapshot drift check, Ubuntu & Windows consumer tests, macOS smoke checks, and Docker Compose acceptance suites.
