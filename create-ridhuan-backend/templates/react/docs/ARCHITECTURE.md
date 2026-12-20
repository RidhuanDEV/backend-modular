# Architecture

## Layers

```mermaid
flowchart LR
  Screen["features: screens"] --> UI["components/ui: controls"]
  Screen --> Query["app: query helpers"]
  Query --> Registry["core/api/endpoints: registry"]
  Query --> Client["core/api/client"]
  Client --> Schemas["core/api/schemas: Zod"]
  Client --> Session["core/session"]
  Client -->|"/api, same origin"| Backend
```

`src/core` does not import React. The React, Vue and Angular templates each carry their own copy of the same core, so there is no shared package to publish.

## One request

1. A screen asks for an entry of the endpoint registry.
2. The client checks the input against the entry's schema. Invalid input is never sent.
3. The client adds the access token and a 15 second limit.
4. The reply is checked against the entry's schema. An unexpected shape becomes an error, not a broken screen.
5. After a write, every resource listed in `changes` is loaded again.

## Session

```mermaid
sequenceDiagram
  participant P as Page
  participant B as Backend
  P->>B: login
  B-->>P: access token (kept in memory) + httpOnly refresh cookie
  P->>B: request with access token
  B-->>P: 401, expired
  P->>B: refresh with the cookie, one tab at a time
  B-->>P: new access token + new cookie
  P->>B: same request again
```

- Requests that fail together share one refresh.
- Tabs take turns through the Web Locks API. The backend ends a session when a refresh token is used twice, so two tabs must not refresh at once.
- Signing out in one tab signs out the others.
- `localStorage` holds only a `signed-in` marker. It tells the page whether a refresh is worth trying and grants nothing.

## Access

`src/routes/_app.tsx` restores the session and loads the profile. Each page below it adds `beforeLoad: requireAccess(...)`. The backend checks every request again. After a 403, the page loads the profile again, because the grants may have changed.

<!-- @feature:notifications:start -->

## Live notifications

`src/features/notifications/notification-bell.tsx` is part of the page header. It shows unread items and announces new ones.

- `src/core/live.ts` reads server-sent events with `fetch`, because the browser's `EventSource` cannot send the access token.
- It starts after the newest item in the list, so old notifications are not announced again. After a lost connection it resumes from the last one it received.
- It reconnects after 1 second, then waits longer each time, up to 1 minute. Silence for 45 seconds counts as a lost connection.
- The list is also loaded every minute. More open tabs rely on that, because a backend allows two to four live connections per user.

<!-- @feature:notifications:end -->
<!-- @feature:uploads:start -->

## File uploads

`src/components/file-upload.tsx` is a form control without a page of its own. Put it where a record needs a file and keep the returned `id`:

```tsx
<FileUpload label="Contract" onUploaded={(file) => setContractId(file.id)} />
```

It uploads as soon as a file is chosen. Show it only with `PERMISSIONS.uploads`. Laravel and Spring Boot can also send the stored file back, each in its own way. The other backends only keep its details, so add a download endpoint before you need one.

<!-- @feature:uploads:end -->

## Failures

| What happens                             | What the user sees                                         |
| ---------------------------------------- | ---------------------------------------------------------- |
| Server unreachable or slow while reading | Two more tries, then a message with "Try again"            |
| No reply to a write                      | "Your change may have been saved", and no automatic repeat |
| Server refuses the input                 | The server's message next to the form                      |
| Reply with an unexpected shape           | A message. The details are in the error's `cause`          |
| Session ended                            | The sign-in page, then back to the same address            |
