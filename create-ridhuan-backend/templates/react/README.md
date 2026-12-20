# Modular React admin frontend

An admin interface for the [Ridhuan backends](https://github.com/RidhuanDEV/backend-modular): sign-in, users, roles, permissions, live notifications and file uploads. It works with the Express, NestJS, Go, ASP.NET Core, FastAPI, Spring Boot, Laravel and Rust templates, because they share one API contract.

**Start here:** [Quick start](#quick-start) · [How it works](docs/ARCHITECTURE.md) · [API contract](docs/API-CONTRACT.md) · [Change the look](DESIGN.md) · [Deploy](docs/DEPLOYMENT.md) · [Test](docs/TESTING.md)

## Stack

| Job                  | Library                                               |
| -------------------- | ----------------------------------------------------- |
| Interface            | React 19.3.1 with TypeScript 6.0.0                    |
| Addresses and guards | TanStack Router                                       |
| Server data          | TanStack Query                                        |
| Forms                | TanStack Form                                         |
| Tables               | TanStack Table                                        |
| Validation           | Zod, for every request and every reply                |
| Checks               | ESLint with typed rules, Vitest, Testing Library, axe |

TypeScript stays on 6.0 because the typed lint rules do not support 7 yet.

## Quick start

You need Node.js `^22.13.0 || >=24.0.0` and a running backend with the `auth` and `rbac` features.

1. In the backend's `.env`, set `REFRESH_TOKEN_TRANSPORT=cookie` (ASP.NET Core: `RefreshCookie__Transport=cookie`) and restart it. Projects made with `--frontend` already have this.
2. Copy `.env.example` to `.env` and set `BACKEND_URL` to the backend's address.
3. Run:

```sh
npm ci
npm run dev
```

4. Open http://localhost:5173 and sign in with the administrator that the backend's seed created.

Signed out after every reload? The backend still sends refresh tokens in the body. Check step 1.

## Commands

| Command             | What it does                                              |
| ------------------- | --------------------------------------------------------- |
| `npm run dev`       | Start the development server                              |
| `npm run build`     | Build the production files in `dist/`                     |
| `npm run typecheck` | Check types                                               |
| `npm run lint`      | Check the code rules                                      |
| `npm run test`      | Run the tests once                                        |
| `npm run verify`    | Run every check. Do this before you push                  |
| `npm run routes`    | Rebuild the route tree. The other scripts already do this |

## Folders

- `src/core/`: the API contract, HTTP client, session and navigation. Plain TypeScript without React.
- `src/app/`: startup, services and shared query helpers.
- `src/components/ui/`: the styled controls. Only these files use raw form elements.
- `src/features/`: one folder per area, with its screens.
- `src/routes/`: one file per address. `src/routeTree.gen.ts` is built from it and stays out of Git.
- `src/styles/tokens.css`: colors, spacing and type. Change the look here.
