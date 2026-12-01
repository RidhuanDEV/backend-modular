# Security Policy

## Reporting a Vulnerability

Do not open a public GitHub issue containing exploit payloads, credentials, or sensitive reproduction details.

Report vulnerabilities privately through GitHub Security Advisories for [RidhuanDEV/modular-springboot](https://github.com/RidhuanDEV/modular-springboot/security/advisories/new). Include:

- Affected endpoint, module, or configuration
- Database provider (`postgresql` or `mysql`) and Java/Spring Boot runtime version
- Minimal reproduction steps without real user data or secrets

## Production Security Baseline

- Keep `DOCS_ENABLED=false` in production (gates `/docs`, `/docs/openapi.json`, and `/docs/specs/*`).
- Keep `REFRESH_COOKIE_SECURE=true`, explicit exact-origin `CORS_ORIGINS`, and strong CSPRNG `JWT_SECRET` / database credentials.
- Never commit `.env`, keystores, dumps, or runtime `uploads/`.
- Run Flyway migrations (`--app.mode=migrate`) and seeding (`--app.mode=seed`) explicitly outside the HTTP server startup path.
