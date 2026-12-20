# Architecture

## One request

```mermaid
flowchart LR
  Client --> Context["request_context: deadline, request ID, error body"]
  Context --> Guard["guard: rate limit"]
  Guard --> Access["authorize: session, role, permission"]
  Access --> Handler
  Handler --> SQLx["SQLx transaction"]
```

| Part | Where |
|---|---|
| Deadline, request ID, error body | `src/lib.rs` |
| Database pools for PostgreSQL and MySQL | `src/store.rs` |
<!-- @feature:auth:start -->
| Routes with their access rules | `App::routes` in `src/modules.rs` |
| Access checks and the `User` extractor | `src/access.rs` |
| Sign-in, sessions and tokens | `src/identity.rs` |
<!-- @feature:auth:end -->
<!-- @feature:redis:start -->
| Rate limit and the shared Redis connection | `src/runtime.rs` |
<!-- @feature:redis:end -->

<!-- @feature:auth:start -->

## Access checks

`Routes::add` takes an `Endpoint` and a handler. An `Endpoint` needs an `Access` rule, so a route without one does not compile. The check runs before the body is read.

| Rule | Who may call |
|---|---|
| `Access::Public` | Everyone |
| `Access::User` | A signed-in user |
<!-- @feature:rbac:start -->
| `Access::Permission(name)` | A role that holds the permission |
<!-- @feature:rbac:end -->

A handler receives the caller through `user: User`. If such a handler is registered as public, every request gets 401.

The token names the user and the session. The session, role and permissions come from the database on every request.
<!-- @feature:redis:start -->

With Redis, `src/cache.rs` keeps them for up to 60 seconds (`ACCESS_CACHE_TTL_SECONDS`). Each entry stores the markers that were current before its database read. Signing out, changing a role or changing its permissions replaces a marker, which makes older entries useless on every instance at once. Endpoints marked `.live()` skip the cache. A failed Redis read goes to the database and never grants access.
<!-- @feature:redis:end -->

<!-- @feature:rbac:start -->
## Changing access

Grants are rows in `role_permissions`. The admin role holds the built-in permissions there like any other role, and every new permission goes to each role that manages permissions.

`src/privilege.rs` keeps three rules inside the transaction of every change:

1. Changes run one at a time, behind a lock on the built-in permissions.
2. Nobody can hand out, remove or manage a permission they do not hold.
3. Each built-in permission keeps at least one active holder.

A new role or a deletion ends the user's sessions.
<!-- @feature:rbac:end -->

## Sessions

Access tokens last 15 minutes. A refresh token works once. Using it twice ends the session.
<!-- @feature:auth:end -->

## Ownership and concurrency

- `App` is cheap to clone. Shared parts sit behind `Arc`.
- A request future can stop at any `.await`. Changes that belong together share one transaction, and the response is read before the commit.
- Password hashing and image decoding run in `spawn_blocking` behind a semaphore, so they cannot stall other requests.
<!-- @feature:notifications:start -->
- Each notification has a `sequence` per recipient. The recipient's row is locked while it is assigned, so numbers become visible in order and a resumed stream misses nothing.
<!-- @feature:notifications:end -->
- The SSE task owns its slot. Dropping it frees the slot, also after a panic.
