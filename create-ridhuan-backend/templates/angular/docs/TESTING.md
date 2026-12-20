# Testing

| Command             | Covers                                                              |
| ------------------- | ------------------------------------------------------------------- |
| `npm run typecheck` | Types, including templates                                          |
| `npm run lint`      | Typed rules, template rules, accessibility, raw controls in screens |
| `npm run test`      | The tests below                                                     |
| `npm run verify`    | Everything, plus the formatting and the production build            |

- `src/core/test/client.test.ts`: refreshing, ending and restoring a session, pagination, missing replies and broken replies.
- `src/core/test/contract.test.ts`: input limits, the endpoint registry, navigation and redirects.
- `src/app/app.test.ts`: the running app with a backend in memory. It signs in, opens a guarded page, adds a role and runs axe.

Use `fakeBackend` from `src/core/test/backend.ts` for new tests. Find elements by role and label, as a person would.

## What these tests cannot show

- Color contrast and layout need a real browser, because jsdom draws nothing.
- The tests use a backend in memory. Before a release, sign in against your real backend and check an expired session, two open tabs and a small screen.
