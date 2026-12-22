# HTTP API

[openapi.json](openapi.json) is the contract. This page is the overview.

The server shows the contract at `/docs` and `/docs/openapi.json`. Both are off when `APP_ENV=production`. Set `DOCS_ENABLED` to `true` or `false` to decide yourself.

Successful replies look like `{ "success": true, "data": ... }`. Failures look like `{ "success": false, "message": "..." }`.

| Request | Access | Purpose |
|---|---|---|
| `GET /live`, `GET /ready`, `GET /health` | none | Process and database health |
| `GET /api/catalog/{id}` | none | One published item |
<!-- @feature:auth:start -->
| `POST /api/auth/register` | none | Create an account |
| `POST /api/auth/login` | none | Sign in |
| `POST /api/auth/refresh`, `POST /api/auth/logout` | refresh token | Renew or end the session |
| `GET /api/auth/me` | signed in | The caller |
<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->
| `GET /api/users`, `GET /api/users/{id}` | `manage_users` | Active users with their role |
| `POST /api/users`, `PATCH /api/users/{id}`, `DELETE /api/users/{id}` | `manage_users` | Manage users. A new role ends the user's sessions |
| `GET /api/roles`, `GET /api/roles/{id}` | `manage_roles` | Roles with their permissions |
| `POST /api/roles`, `PATCH /api/roles/{id}`, `DELETE /api/roles/{id}` | `manage_roles` | Manage custom roles |
| `POST /api/roles/{id}/permissions` | `manage_roles` | Replace a role's permissions |
| `GET /api/permissions`, `GET /api/permissions/{id}` | `manage_permissions` | The permission catalog |
| `POST /api/permissions`, `PATCH /api/permissions/{id}`, `DELETE /api/permissions/{id}` | `manage_permissions` | Manage custom permissions |
<!-- @feature:rbac:end -->
<!-- @feature:notifications:start -->
| `GET /api/notifications` | signed in | The caller's messages, 50 per page. `X-Next-Cursor` leads to older ones |
| `GET /api/notifications/stream` | signed in | New messages as server-sent events. `Last-Event-ID` resumes |
| `POST /api/notifications` | `manage_notifications` | Send a message |
| `PATCH /api/notifications/{id}/read` | signed in | Mark as read |
<!-- @feature:notifications:end -->
<!-- @feature:uploads:start -->
| `POST /api/upload` | `manage_uploads`, or signed in without `rbac` | One PNG, JPEG or PDF up to 10 MiB (`UPLOAD_MAX_BYTES`) |
| `GET /api/upload/{id}` | the uploader or an administrator | File details |
<!-- @feature:uploads:end -->

Unknown fields, unknown query parameters, wrong types and values over their limit are refused with 400 or 422.

Paths, input limits and replies match the other Ridhuan backends, so the ready-made React, Vue and Angular frontends work with it. Two things are specific to Rust:

- Send `X-Requested-With: XMLHttpRequest` to receive the refresh token as an `httpOnly` cookie. No setting is needed.
- There is no CORS support. Serve the page and the API from one address, as the frontends' proxy does.
