# Security Policy

## Supported Versions

Security fixes are maintained on the `main` branch of `backend-modular`, the latest published release of **`create-ridhuan-backend`**, and the `main` branches of the seven framework source repositories.

| Component | Supported |
| --- | --- |
| `create-ridhuan-backend` (`1.7.x` / latest) | Yes |
| `backend-modular` (`main` branch) | Yes |
| Framework submodules (`main` branch) | Yes |
| Older `1.x` CLI releases | Upgrade to latest |

## Reporting a Vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Please report security issues privately using **GitHub Security Advisories** ("Report a vulnerability" under the **Security** tab of [RidhuanDEV/backend-modular](https://github.com/RidhuanDEV/backend-modular/security/advisories/new)).

Include as much of the following as possible:

- Affected component (CLI or specific framework template: `express-typescript`, `nestjs`, `golang`, `dotnet`, `fastapi`, `springboot`, `laravel`) and database provider (`postgresql` or `mysql`)
- Exact file path, endpoint, or configuration involved
- Minimal reproduction steps or proof-of-concept payload
- Impact assessment and any suggested remediation

### Response Targets

- **Acknowledgment:** within 72 hours
- **Triage & severity assessment:** within 7 days
- **Coordinated fix & disclosure:** targeted within 14–30 days depending on severity (`CRITICAL`/`HIGH` prioritized first)

## Security Architecture Baseline

All seven templates and the CLI are engineered against shared security invariants (see [AGENTS.md](AGENTS.md)):

- Parameterized SQL queries only (zero raw SQL interpolation)
- Pinned JWT algorithms, rotating refresh tokens with family reuse revocation, configurable idle/absolute session lifetimes, and optional `HttpOnly` + `Secure` + `SameSite` cookie transport with CSRF `X-Requested-With` checks
- Live-DB RBAC authorization with anti-privilege-escalation invariants and per-IP + per-account login rate limiting
- Strict request validation, explicit response DTOs, `Content-Security-Policy`, SRI on docs UI assets, and `DOCS_ENABLED=false` gating in production
- Magic-byte + MIME upload validation, canonical local storage path containment, and `Content-Disposition: attachment` on object storage
- Structured JSON logging with recursive secret/PII/cookie redaction, CRLF-safe email headers, non-production email sink/allowlist guards, and fail-closed production startup/Compose checks

## Safe Forking & Cloning Checklist

Before deploying a forked or generated project to production:

1. Never commit `.env`, TLS private keys, database dumps, or local upload directories.
2. Replace every `CHANGE_ME_*` placeholder with high-entropy secrets generated via a CSPRNG (the CLI does this automatically into the ignored `.env`).
3. Keep `DOCS_ENABLED=false`, `REFRESH_COOKIE_SECURE=true`, and an explicit exact-origin `CORS_ORIGINS` allowlist in production.
4. Run database migrations and seeding explicitly as release/init steps — never inside the API process at startup.
