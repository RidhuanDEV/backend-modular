# HTTP API

The running server publishes the full OpenAPI document at `/docs/openapi.json` and a viewer at `/docs`. This page is the overview. The source of truth is `src/ModularBackend.Api/Endpoints/EndpointRegistry.cs`.

Successful replies look like `{ "success": true, "data": ... }`, with `meta` on paginated lists. Failures look like `{ "success": false, "message": "..." }`. Send `Authorization: Bearer <token>` for every request that needs a signed-in user.

<!-- @feature:auth:start -->

## Sign-in

| Request | Permission | Success | Purpose |
|---|---|---|---|
| `POST /api/auth/register` | none | 201 | Create an account with the default role. |
| `POST /api/auth/login` | none | 200 | Sign in. |
| `POST /api/auth/refresh` | none | 200 | Exchange the refresh token for new tokens. |
| `POST /api/auth/logout` | none | 204 | End the session. |
| `GET /api/auth/me` | signed in | 200 | The caller, with permissions. |

The refresh token comes back in the body, or in an `httpOnly` cookie when `RefreshCookie__Transport=cookie`. With the cookie, send the header `X-Requested-With` on refresh and logout.

## Users

| Request | Permission | Success | Purpose |
|---|---|---|---|
| `GET /api/users` | `manage_users` | 200 | List users. Accepts `page`, `limit`, `search`, `sortBy`, `orderBy`, `fields`. |
| `GET /api/users/{id}` | `manage_users` | 200 | One user with role and permissions. |
| `POST /api/users` | `manage_users` | 201 | Add a user. Always checks access in the database. |
| `PATCH /api/users/{id}` | `manage_users` | 200 | Change email or role. Always checks access in the database. |
| `DELETE /api/users/{id}` | `manage_users` | 204 | Remove a user. Always checks access in the database. |

<!-- @feature:auth:end -->
<!-- @feature:rbac:start -->

## Roles and permissions

| Request | Permission | Success | Purpose |
|---|---|---|---|
| `GET /api/roles` | `manage_roles` | 200 | List roles with permissions. |
| `GET /api/roles/{id}` | `manage_roles` | 200 | One role. |
| `POST /api/roles` | `manage_roles` | 201 | Add a role. Always checks access in the database. |
| `PATCH /api/roles/{id}` | `manage_roles` | 200 | Rename a role. Always checks access in the database. |
| `DELETE /api/roles/{id}` | `manage_roles` | 204 | Remove an unused role. Always checks access in the database. |
| `POST /api/roles/{id}/permissions` | `manage_roles` | 200 | Replace the permissions of a role. Always checks access in the database. |
| `GET /api/permissions` | `manage_permissions` | 200 | List permissions. |
| `GET /api/permissions/{id}` | `manage_permissions` | 200 | One permission. |
| `POST /api/permissions` | `manage_permissions` | 201 | Add a permission. Always checks access in the database. |
| `PATCH /api/permissions/{id}` | `manage_permissions` | 200 | Rename a permission. Always checks access in the database. |
| `DELETE /api/permissions/{id}` | `manage_permissions` | 204 | Remove a permission. Always checks access in the database. |

<!-- @feature:rbac:end -->
<!-- @feature:uploads:start -->

## Files

| Request | Permission | Success | Purpose |
|---|---|---|---|
| `POST /api/upload` | `manage_uploads` | 201 | Upload one file as `file`. |
| `GET /api/upload/{id}` | `manage_uploads` | 200 | File details or download, for its owner. |

<!-- @feature:uploads:end -->
<!-- @feature:notifications:start -->

## Notifications

| Request | Permission | Success | Purpose |
|---|---|---|---|
| `POST /api/notifications` | `manage_notifications` | 201 | Send a notification. |
| `GET /api/notifications` | signed in | 200 | The caller's notifications. |
| `PATCH /api/notifications/{id}/read` | signed in | 200 | Mark one as read. |
| `GET /api/notifications/stream` | signed in | 200 | Live notifications as server-sent events. |

<!-- @feature:notifications:end -->

## Health

`GET /live` reports the process, `GET /ready` the database and any required Redis. `GET /health` stays for older clients.

## Input limits

| Field | Rule |
|---|---|
| `email` | Valid address, up to 255 characters. Stored trimmed and in lower case |
| New `password` | At least 6 characters and at most 72 bytes |
| Role `name` | 1 to 64 characters, not only spaces |
| Permission `name` | 1 to 128 characters, not only spaces |
| `permissionIds` | At least one ID, no repeats |
| Notification `title` | 1 to 160 characters on one line |
| Notification `body` | 1 to 4000 characters, not only spaces |
| `page`, `limit` | Whole numbers. `limit` is at most 100 |
| `sortBy` | `email`, `createdAt` or `updatedAt` |

The server answers 400 for anything else, including unknown fields, unknown query parameters, `null` in place of an optional value, numbers sent as text, and broken JSON. It never guesses.

## Status codes

| Code | Meaning |
|---|---|
| 400 | The input is wrong. `message` says why |
| 401 | Not signed in, or the token is no longer valid |
| 403 | Signed in, but not allowed |
| 404 | Not found, or it belongs to someone else |
| 409 | It already exists, or something still uses it |
| 413, 415 | The body is too large, or not JSON |
| 429 | Too many requests |
| 503 | The database or a required Redis cannot be reached |
