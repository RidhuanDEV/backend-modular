# AGENTS.md: Angular frontend

Rules for everyone who changes this project, people and coding agents alike.

## Codebase map

- **Requests**: `src/core/api/endpoints.ts` lists every one. `src/core/api/schemas.ts` holds their input limits and reply shapes.
- **HTTP and session**: `src/core/api/client.ts` and `src/core/session.ts`.
- **Access**: `src/core/navigation.ts` decides what to show. `page(path, access, load)` in `src/app/routes.ts` is the only way to add a route, so every route has a guard.
- **Services**: `src/app/services.ts` creates the client, session, notices and query cache.
- **Controls**: `src/components/ui/`. Screens live in `src/features/<area>/`.
- **Look**: `src/styles/tokens.css`. Read [DESIGN.md](DESIGN.md) first.

## Add a screen

1. Check the endpoint in the backend's registry: method, path, permission, input limits and reply.
2. Add its schemas to `schemas.ts` and its entry to `endpoints.ts`. List in `changes` every resource that a write makes outdated.
3. Add `page("<name>", PERMISSIONS.<name>, ...)` in `src/app/routes.ts`, and the screen in `src/features/<name>/`. Add it to `src/core/navigation.ts`.
4. Read with `injectQuery(() => queryFor(api, endpoint, request))`, with `app-query-state` while there is no data. Write with `injectAction(endpoint)`.
5. Build the form with `injectForm` with a schema from `src/core/api/schemas.ts`, and `[tanstackField]` plus `[field]` on the control.
6. Add a test to `src/app/app.test.ts`, update [docs/API-CONTRACT.md](docs/API-CONTRACT.md), and run `npm run verify`.

## API and security rules

1. Never call `fetch` in a screen. Go through `endpoints.ts`, so input and replies are always checked.
2. Request schemas are strict objects with the same limits as the backend. Never loosen one to make a request pass.
3. Never store a token in `localStorage`, `sessionStorage` or a readable cookie. The access token stays in memory and the refresh token in the `httpOnly` cookie.
4. Hiding a button is not security. The backend checks every request again.
5. Writes are never repeated automatically. When no reply arrives, say that the change may have been saved.
6. Show `message` from the server. Do not read its `errors` field or compare message texts, because backends differ there.
7. Clear the query cache when a session ends. Data from one account must never reach the next.
8. Pass redirect targets through `safeRedirect`.

## TypeScript rules

- No `any`, no type assertions (`as`, `!`) and no `@ts-ignore`. `as const` is fine. Parse unknown data with Zod.
- Await, return or handle every promise.
- Use braces on every `if` and loop, and at most three levels of nesting. Prefer early returns.
- Model exclusive states as a union, such as `{ kind: "edit", user }`, not as several booleans.
- Classes declare their fields and receive what they need through the constructor.
- A comment explains why, not what.

## Angular rules

- Use standalone components with `OnPush`, `input()`, `output()` and `signal()`. The app runs without Zone.js, so plain fields do not refresh the screen.
- Derive values with `computed()`. Do not write to signals inside an effect.
- Call `inject...` functions only in field initializers and constructors.
- Put `[tanstackField]` and `[field]` on the same element. The directive marks that control for checking when the field changes.
- Put list filters, sorting and the page number in the query parameters, parsed with a Zod schema.
- Open a dialog with `@if`. Do not pass an `open` input.
- Clean up subscriptions with `DestroyRef`. Never use `bypassSecurityTrust...` on data from users.

## Interface rules

- Screens use the controls in `src/components/ui`. ESLint refuses raw `button`, `input`, `select`, `textarea` and `dialog` elements there.
- Every view handles loading, empty, error and success.
- Every control has a visible label, a focus ring and a target of at least 44 pixels.
- Use color names from `tokens.css`, never a literal color. Text needs a contrast of 4.5:1 in light and dark.
- Pages must not scroll sideways at 360 pixels. Wide tables scroll inside their frame.
- Write short labels that name the action, such as "Delete user".

## Keep documents current

| Change                         | Update                                                                  |
| ------------------------------ | ----------------------------------------------------------------------- |
| Endpoint, limit or reply       | [docs/API-CONTRACT.md](docs/API-CONTRACT.md)                            |
| Folder, library or data flow   | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [README.md](README.md) |
| Color, spacing or type         | [DESIGN.md](DESIGN.md)                                                  |
| Environment, Docker or headers | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)                                |

## Before you finish

Run `npm run verify` and report what it printed. Say which parts you did not test, for example another backend or a real browser. Do not commit, push or add a dependency unless you were asked to.
