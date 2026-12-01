# Security Policy

## Reporting a Vulnerability

Do not open a public GitHub issue containing exploit payloads, credentials, or sensitive reproduction details.

Report vulnerabilities privately through GitHub Security Advisories for [RidhuanDEV/modular-laravel](https://github.com/RidhuanDEV/modular-laravel/security/advisories/new). Include:

- Affected endpoint, module, or configuration
- Database provider (`postgresql` or `mysql`) and PHP/Laravel version
- Minimal reproduction steps without real user data or secrets

## Production Security Baseline

- Keep `DOCS_ENABLED=false` and `APP_DEBUG=false` in production.
- Configure explicit exact-origin `CORS_ORIGINS`, distinct high-entropy `APP_KEY` and `JWT_SECRET`, and `REFRESH_COOKIE_SECURE=true`.
- Keep structured JSON logging enabled (`LOG_CHANNEL=stderr`) with sensitive field redaction; never log secrets or tokens.
- Never commit `.env`, certificates, database dumps, or runtime `storage/` uploads.
