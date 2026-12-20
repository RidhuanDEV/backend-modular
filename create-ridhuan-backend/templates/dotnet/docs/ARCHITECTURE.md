# Architecture

## One request

```mermaid
flowchart LR
  Client --> Pipeline["Pipeline from the registry"]
  Pipeline --> Handler["Handler: translate only"]
  Handler --> Service["Service: rules and transaction"]
  Service --> Data["EF Core"]
  Service --> Audit["Audit entry, same transaction"]
```

| Part | Where |
|---|---|
| Endpoint registry | `src/ModularBackend.Api/Endpoints/EndpointRegistry.cs` |
| Pipeline | `EndpointFilter` in `src/ModularBackend.Api/Authorization/EndpointAuthorization.cs` |
| Input rules | attributes on the records in `src/ModularBackend.Api/Contracts/Requests.cs` |
| Business rules | `src/ModularBackend.Application/BackendService.cs` |
| Migrations | `src/ModularBackend.Infrastructure/Persistence/` |

The pipeline checks in this order: token signature, rate limit, user status, input, permission, query parameters. Startup fails when a route has no registry entry, so no endpoint can run without its rules.

<!-- @feature:auth:start -->

## Access checks

A token says who is calling. It never says what they may do. Every request loads the user's status and role permissions.
<!-- @feature:redis:start -->

With the `redis` feature and `Cache__Enabled=true`, `src/ModularBackend.Infrastructure/Caching/AccessCache.cs` keeps both for up to 60 seconds:

```mermaid
sequenceDiagram
  participant A as Server A
  participant R as Redis
  participant D as Database
  A->>R: read marker and entry
  alt entry carries the current marker
    R-->>A: permissions
  else missing or outdated
    A->>D: read permissions
    A->>R: store them with the marker read before
  end
  Note over R: After a change commits, the marker is replaced.<br/>Every older entry is ignored at once, on every server.
```

- Endpoints marked live in the registry skip the cache. These are the ones that change access.
- When Redis fails, checks read the database. A failed read never grants access.
- The 60 seconds only matter when a change cannot reach Redis.
<!-- @feature:redis:end -->

## Sessions

Access tokens last 15 minutes. A refresh token works once. Using it twice ends the whole session, because someone may have copied it. Deleting a user or changing their role ends all their sessions.
<!-- @feature:auth:end -->

## Writes

- A required audit entry is saved in the same transaction as the change. If it fails, the change is undone.
- Email, files and other network calls stay outside transactions.
- Work that depends on saved data, such as clearing a cache, runs after the commit.
<!-- @feature:email-worker:start -->
- Email goes through a table and a separate worker. A message can arrive twice, but it is not lost.
<!-- @feature:email-worker:end -->

## When something fails

| Failure | Effect |
|---|---|
| Database down | `/ready` fails and requests answer 503 |
<!-- @feature:redis:start -->
| Redis down, used only as a cache | Slower. Everything reads the database |
| Redis down, used for rate limits | `/ready` fails and sign-in answers 503 |
<!-- @feature:redis:end -->
