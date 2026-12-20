# API contract

The backends and this frontend check the same rules. The limits live in `src/core/api/schemas.ts`.

## Endpoints

| Request                                                | Needs                | Sends                                          | Uses from `data`                            |
| ------------------------------------------------------ | -------------------- | ---------------------------------------------- | ------------------------------------------- |
| `POST /api/auth/register`                              | nothing              | `email`, `password`                            | `id`                                        |
| `POST /api/auth/login`                                 | nothing              | `email`, `password`                            | `token`                                     |
| `POST /api/auth/refresh`                               | refresh cookie       | `{}`                                           | `token`                                     |
| `POST /api/auth/logout`                                | refresh cookie       | `{}`                                           | nothing                                     |
| `GET /api/auth/me`                                     | session              |                                                | `id`, `email`, `roleId`, `permissions`      |
| `GET /api/users`                                       | `manage_users`       | `page`, `limit`, `search`, `sortBy`, `orderBy` | `id`, `email`, `roleId`, `role`, and `meta` |
| `POST /api/users`                                      | `manage_users`       | `email`, `password`, `roleId`                  | `id`                                        |
| `PATCH /api/users/{id}`                                | `manage_users`       | `email`, `roleId`                              | nothing                                     |
| `DELETE /api/users/{id}`                               | `manage_users`       |                                                | nothing                                     |
| `GET /api/roles`                                       | `manage_roles`       | `page` when the list is paginated              | `id`, `name`, `permissions`                 |
| `POST /api/roles`, `PATCH /api/roles/{id}`             | `manage_roles`       | `name`                                         | `id` after creating                         |
| `DELETE /api/roles/{id}`                               | `manage_roles`       |                                                | nothing                                     |
| `POST /api/roles/{id}/permissions`                     | `manage_roles`       | `permissionIds`                                | nothing                                     |
| `GET /api/permissions`                                 | `manage_permissions` | `page` when the list is paginated              | `id`, `name`                                |
| `POST /api/permissions`, `PATCH /api/permissions/{id}` | `manage_permissions` | `name`                                         | `id` after creating                         |
| `DELETE /api/permissions/{id}`                         | `manage_permissions` |                                                | nothing                                     |

Successful replies look like `{ "success": true, "data": ... }`. Failures look like `{ "success": false, "message": "..." }`. Requests send `X-Requested-With`, which the backends require for cookie requests.

## Input limits

| Field             | Rule                                                        |
| ----------------- | ----------------------------------------------------------- |
| `email`           | Valid address, up to 255 characters, trimmed and lowercased |
| New `password`    | At least 6 characters, up to 72 bytes                       |
| Role `name`       | 1 to 64 characters after trimming                           |
| Permission `name` | 1 to 128 characters after trimming                          |
| `permissionIds`   | At least one, no repeats                                    |
| `page`            | A whole number from 1                                       |
| `limit`           | 1 to 100                                                    |
| `sortBy`          | `email` or `createdAt`                                      |

<!-- @feature:notifications:start -->

## Notifications

| Request                              | Needs                  | Sends                          | Uses from `data`                             |
| ------------------------------------ | ---------------------- | ------------------------------ | -------------------------------------------- |
| `GET /api/notifications`             | session                |                                | `id`, `title`, `body`, `readAt`, `createdAt` |
| `POST /api/notifications`            | `manage_notifications` | `recipientId`, `title`, `body` | `id`                                         |
| `PATCH /api/notifications/{id}/read` | session                |                                | nothing                                      |
| `GET /api/notifications/stream`      | session                | `Last-Event-ID`                | one `notification` event per new item        |

A title has 1 to 160 characters on one line. A body has 1 to 4000 characters.

<!-- @feature:notifications:end -->
<!-- @feature:uploads:start -->

## File uploads

| Request            | Needs            | Sends             | Uses from `data`                                      |
| ------------------ | ---------------- | ----------------- | ----------------------------------------------------- |
| `POST /api/upload` | `manage_uploads` | `file`, as a form | `id`, `originalName`, `mimeType`, `size`, `createdAt` |

A file is a PNG, JPEG or PDF up to 10 MB. Change `LIMITS.fileBytes`, the backend's `UPLOAD_MAX_BYTES` and `client_max_body_size` in `nginx.conf.template` together.

<!-- @feature:uploads:end -->

## Refused input

The backends answer 400 or 422 to anything else, including unknown fields and unknown query parameters.

## Not covered

- The list of roles a user may grant is decided by the backend. The page shows its message when it refuses.
