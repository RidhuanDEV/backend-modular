# create-ridhuan-backend

Create a backend project with your preferred framework and database. The CLI copies a working starter, writes your configuration, and gives you instructions for running it.

Choose **Express, NestJS, Go, ASP.NET Core, FastAPI, Spring Boot, Laravel, or Rust Axum**, with **PostgreSQL or MySQL**. The preset and feature selection determine which modules are included.

**Rust Axum** · Run `npx create-ridhuan-backend@2.1.1 orders --template rust --database postgresql --preset minimal`. Choose `mysql` for MySQL. Rust 1.100.1 and a C toolchain are needed for builds. Pass `--no-install` to defer Cargo fetch. Supply DATABASE_URL privately and follow GETTING-STARTED.md. The Cargo package stays named modular-rust to preserve the lockfile. The server binds to loopback by default. Review APP_BIND and host port publication before exposing it. Choose minimal (default), auth-rbac, full or --features. The generator prunes modules and uses Cargo-resolved dependency subsets. Uploads support conditional writes and recovery for local or S3 PNG storage. Use `--mode docker` to generate Compose instructions and skip the host Cargo fetch. Unsupported options fail before project creation.

## Add a frontend

```sh
npx create-ridhuan-backend@latest my-app --template nestjs --frontend react --yes
```

Choose `react`, `vue` or `angular`. The project then has two independent folders:

| Path | What it is |
| --- | --- |
| `backend/` | The selected backend, exactly as without this option |
| `frontend/` | The admin interface, with its own README, rules and docs |
| `README.md`, `AGENTS.md`, `CLAUDE.md` | How the two fit together |
| `compose.yaml` | Runs both behind http://localhost:3000 |

The frontend needs `auth` and `rbac`, so the CLI adds them. Features that the backend lacks, such as `notifications` or `uploads`, are left out of the frontend too. The CLI sets the backend to send the refresh token as an `httpOnly` cookie. For Rust it writes `backend/.env` with random values for Compose. Without `--frontend`, nothing changes.

## Preview and repeat generation

These examples use a local build from this checkout. Run them from the CLI directory.

```sh
node dist/bin/index.js orders -t nestjs --features email-worker --deployment api-worker --dry-run --save-config
node dist/bin/index.js orders -t nestjs --features email-worker --deployment api-worker --yes --save-config --no-install
node dist/bin/index.js another --config orders/ridhuan.config.json --no-install
node dist/bin/index.js review --regenerate orders --dry-run
node dist/bin/index.js review --regenerate orders
```

- `--dry-run` uses noninteractive defaults and validates the snapshot and resolved choices. It prints JSON with the absolute destination, portable options, intended dependency installation, config path and conflicts. A destination conflict returns exit code 1. Invalid input fails on stderr. The preview skips writes, Git, tool checks, dependency installation and database probes.
- `--save-config` writes `ridhuan.config.json` inside a new project. Existing commands still work without it. Keep the file for replay. The saved choices include resolved features, port, storage type, Redis selection, deployment if selected, and applicable Go or Java identifiers. Database connection details, S3 endpoints, credentials and the destination name stay out. Supply environment settings separately.
- `--config <file>` generates a project from a regular JSON file up to 16 KiB. It saves the resolved configuration in the new project. Pass the destination separately. Only `--yes`, `--no-install`, `--experimental`, `--dry-run` and `--save-config` may accompany this option. Unknown keys and incompatible selections fail before generation.
- `--regenerate <source>` reads the saved configuration from a sibling project. Choose a **new** destination, even if an existing directory is empty. The source and its secrets stay untouched. Dependencies are deferred. Compare changes before merging, check the port and configure external services before starting the new project. A failed generation can leave an incomplete destination. Use a fresh name for the next attempt.
- An older project without saved choices can use a hand-written configuration and `--config` with a new destination. Replay uses the current CLI templates. Pin your CLI version for reproducible scaffolds.

A configuration requires `schemaVersion` and `template`. Select either a preset or a feature array. Additional optional fields are `frontend`, `database`, `deployment`, `mode`, `port` (integer), `redis` (boolean), `storage`, `java-package` and `go-module`. Framework restrictions apply. Rust accepts the legacy `--experimental` flag but no longer requires it. Reuse the saved preset or resolved features with either provider.

```json
{
  "schemaVersion": 1,
  "template": "nestjs",
  "database": "mysql",
  "features": ["email-worker"],
  "deployment": "api-worker",
  "port": 3100
}
```

## Deployment choices

All eight frameworks accept `--deployment` independently of `--mode manual|docker` and the feature preset. Omitting it retains the existing startup behavior. For a local build, run the following from the CLI directory after building.

```sh
node dist/bin/index.js catalog --template golang --deployment modular-monolith --preset minimal --yes
node dist/bin/index.js orders --template laravel --deployment api-worker --features email-worker --mode docker --yes
node dist/bin/index.js inbox --template nestjs --deployment microservice --features notifications --yes
```

| Choice | Effect |
| --- | --- |
| `modular-monolith` | One application release. When selected, the native email worker retains its existing process and Compose behavior. |
| `api-worker` | Requires `email-worker`. Start the API stack first. Run the background profile independently. The native worker keeps the same application outbox. |
| `microservice` | Requires `notifications`. Adds a standalone Node.js comparison service that accepts authenticated observations from a local client. It cannot send mail or modify application data. |

For explicit selections, read DEPLOYMENT.md and GETTING-STARTED.md in the generated project. Rust supports manual and Compose deployment. Select email-worker for api-worker or notifications for the microservice observer. Its instructions are in GETTING-STARTED.md. Unsupported selections fail before creating a project. No deployment command provisions a production host.

**Start here:** [Get the CLI](#get-the-cli) → [Create a project](#create-a-project) → [Run your application](#run-your-application).

| Looking for… | Go to |
| --- | --- |
| Frameworks and required tools | [Choose a framework](#choose-a-framework) |
| Windows, macOS, Linux, and Docker | [Choose how to run it](#choose-how-to-run-it) |
| What the generated folders contain | [Understand your project](#understand-your-project) |
| Ports, Redis, storage, and other options | [Customize your setup](#customize-your-setup) |
| Detailed framework documentation | [Where to read next](#where-to-read-next) |
| Package tests and publication | [For maintainers](#for-maintainers) |

## Features

- Seven stable choices and opt-in Rust, each with PostgreSQL or MySQL.
- Typed starters with authentication, live permissions, audit, uploads, notifications, and an email worker.
- Manual or Docker setup, optional Redis and S3, and fresh local secrets.
- A generated setup guide and source/hash provenance for your selected template.

## Requirements

Run the CLI with Node `^22.22.2`, `^24.15.0` or `>=26.0.0 <27`. Docker mode needs Docker Engine and Compose 2.24.4+; manual mode also needs the selected framework tools shown below. You need a database, but Redis, S3, and SMTP are optional.

## Get the CLI

Start the published CLI's guided setup:

```sh
npx create-ridhuan-backend@latest my-api
```

Or use npm create:

```sh
npm create ridhuan-backend@latest my-api
```

For a global installation:

```sh
npm install --global create-ridhuan-backend@latest
create-ridhuan-backend --help
```

The examples below use `create-ridhuan-backend` after global installation. You can also put `npx` before it to use a published version without installing globally.

<details>
<summary>Use a packed source artifact instead of a published release</summary>

Repository changes reach npm only after publication. To try an exact source revision, get the `cli-package` artifact from a completed [GitHub Actions run](https://github.com/RidhuanDEV/backend-modular/actions/workflows/cli-templates.yml), or [build it locally](#for-maintainers).

```sh
npm install --global ./create-ridhuan-backend-1.8.0.tgz
create-ridhuan-backend --help
```

Use the actual archive filename if its version differs. For npm-create options, add `--` before them:

```sh
npm create ridhuan-backend@latest my-api -- --template express-typescript --yes
```

`@latest` uses the published release, not unpublished repository changes.

</details>

## Create a project

**Guided setup:**

```sh
create-ridhuan-backend my-api
```

The wizard asks for your framework, database, run mode, ports, and optional Redis or S3 storage. Password input is hidden. Leaving a password empty generates one for you.

**Express + PostgreSQL + Docker, without prompts:**

```sh
create-ridhuan-backend my-api --template express-typescript --database postgresql --mode docker --yes
```

**Laravel + MySQL + Docker:**

```sh
create-ridhuan-backend my-api --template laravel --database mysql --mode docker --yes
```

**Dynamic composable features (all 7 frameworks):**

Choose a curated preset (`minimal`, `auth-rbac`, `full`) or pick any custom combination via `--features` across **Express, NestJS, Go, ASP.NET Core, FastAPI, Spring Boot, Laravel, or Rust Axum** (dependencies auto-resolve cleanly; excluded modules, packages, env vars, migrations, and Compose services are pruned):

```sh
# Auth + RBAC only (no uploads, notifications, email worker, or Redis)
create-ridhuan-backend my-api --template express-typescript --preset auth-rbac --yes

# Auth + Redis + Uploads only (auto-enables auth; no RBAC or notifications)
create-ridhuan-backend my-api --template nestjs --features uploads,redis --yes

# Minimal API + Health + OpenAPI only
create-ridhuan-backend my-api --template fastapi --preset minimal --yes
```

Available modular features: `auth`, `rbac` (requires `auth`), `audit`, `redis`, `uploads` (requires `auth`), `notifications` (requires `auth`), `email-worker` (requires `notifications`), `otel`.

`--yes` accepts defaults for remaining settings. Without it, the CLI prompts for anything you have not supplied. Defaults are Express, PostgreSQL, and manual mode.

The CLI creates your project; it does not start the application. Open **`GETTING-STARTED.md`** for the next commands. Generated passwords are saved in the ignored **`.env`** file and are not printed.

## Choose a framework

Every framework supports PostgreSQL and MySQL. These host tools are for **manual mode**; Docker builds the application inside containers.

| Framework | `--template` value | Main tools for manual mode | Default API port |
| --- | --- | --- | --- |
| Express TypeScript | `express-typescript` | Node 24.15+ and npm, below Node 27 | 3000 |
| NestJS | `nestjs` | Node 24.15+ and npm, below Node 27 | 3000 |
| Go | `golang` | Go 1.27.2 | 8080 |
| ASP.NET Core | `dotnet` | .NET SDK 10.0.401 | 5080 |
| FastAPI | `fastapi` | Python 3.13.18 and uv 0.13.13+ | 8000 |
| Spring Boot | `springboot` | JDK 25; included Maven Wrapper 3.9.16 | 8080 |
| Laravel | `laravel` | 64-bit PHP 8.5, required extensions, Composer 2.9.8+ | 8000 |

The CLI itself needs Node `^22.22.2`, `^24.15.0` or `>=26.0.0 <27`. Your generated guide lists exact application requirements. Laravel also needs the selected PDO database driver. The .NET env loader uses PowerShell 7 on Windows or Python 3 on Linux/macOS.

## Choose how to run it

| Mode | Where the application runs | What the CLI does |
| --- | --- | --- |
| `--mode docker` | Inside Linux containers | Prepares Compose; skips host application dependency installation |
| `--mode manual` | Directly on your computer or server | Checks framework tools and installs dependencies |
| Either mode with `--no-install` | You decide later | Generates files and defers tool checks and installation |

Docker mode needs Docker Engine and Compose 2.24.4+. Node is still needed to run the CLI, but host PHP, Java, Go, or .NET is not needed to build their containers.

The same Compose setup runs on a Linux server or through Docker Desktop with Linux containers on Windows/macOS. **The CLI does not ask for a server OS.** It adapts local commands where needed, such as Windows Maven wrappers.

You receive **one selected framework project**. “Fourteen combinations” means seven frameworks × two databases in our test matrix. It does not mean fourteen projects or OS-specific Docker setups in your generated folder. Database alternatives and optional override files may remain beside the active Compose file.

## Run your application

Follow your generated `GETTING-STARTED.md`: its commands match your framework, database, and ports.

### Express + Docker example

After generating the Express Docker example above:

```sh
cd my-api
docker compose up --build -d --wait
docker compose exec app npm run seed:prod
```

Compose runs migrations before starting the application. The explicit seed command creates initial application data. The API process itself does not run migrations or seed.

| Default address | Purpose |
| --- | --- |
| `http://localhost:3000/docs` | Browse API documentation |
| `http://localhost:3000/live` | Check that HTTP is responding |
| `http://localhost:3000/ready` | Check required dependencies |

Other frameworks have different seed commands. Spring Boot also builds the app image separately before starting Compose; use its generated guide.

### Express + manual example

Generate with `--mode manual`. Provide the selected database first, create the database named in `.env`, and make sure its credentials match. Then:

```sh
cd my-api
npm run prisma:migrate:deploy
npm run build
npm run seed
npm start
```

Manual mode normally installs dependencies. If you used `--no-install`, run `npm ci` first. To process notification emails, run `npm run worker` in a separate terminal after building. SMTP is disabled by default.

## Understand your project

Folder names follow each framework's conventions. The generated framework README explains its own structure; linked technical reference and upgrade guides hold the deeper contracts.

<details>
<summary>Explore a generated Express project and its helper files</summary>

Here is a shortened **generated Express project**, including files the CLI adds:

```text
my-api/
├── src/
│   ├── app.ts                 # Connects Express middleware and routes
│   ├── server.ts              # Starts the HTTP server
│   ├── config/                # Environment, Prisma, and Redis settings
│   ├── constants/             # Permissions, modules, and audit identifiers
│   ├── core/                  # Shared auth, audit, cache, HTTP, and services
│   ├── modules/               # auth, user, roles, permissions, notifications, upload
│   ├── scripts/               # Seed, CRUD generator, email worker, cleanup
│   ├── docs/                  # OpenAPI generation and Swagger setup
│   ├── types/                 # Shared types and Express request declarations
│   └── utils/                 # Response and pagination helpers
├── prisma/                    # PostgreSQL schema and migration history
│   └── mysql/                 # MySQL schema and independent migrations
├── scripts/                   # Docker service helpers; explained below
├── tests/                     # Application and database integration checks
├── docs/                      # Upgrade and operational guidance
├── Dockerfile                 # Builds the application container
├── docker-compose.yml         # Active stack for the chosen database
├── docker-compose.mysql.yml   # Alternative MySQL stack
├── docker-compose.override.yml # Host port mappings
├── .env                       # Settings and secrets; ignored by Git
├── .env.example               # Configuration reference
├── .env.mysql.example         # MySQL configuration reference
├── .gitignore
├── package.json               # Dependencies and application commands
├── package-lock.json          # Locked dependency versions
├── prisma.config.ts           # Selects database schema and migrations
├── tsconfig.json              # TypeScript compiler configuration
├── eslint.config.js           # Code lint rules
├── backend-template.json      # Selected template, database, and source revision
├── AGENTS.md                  # Engineering and security rules for AI/human contributors
├── CLAUDE.md                  # Claude Code quickstart referencing AGENTS.md
├── SECURITY.md                # Security policy and vulnerability reporting
├── CONTRIBUTING.md            # Contribution and verification guidelines
├── GETTING-STARTED.md          # Instructions matching CLI choices
├── DEVELOPER-GUIDE.md          # Feature development and module contracts
├── README.md                  # Framework setup and configuration
└── LICENSE
```

### Inside a feature module

The `user` module demonstrates the pattern:

| File or folder | Responsibility |
| --- | --- |
| `user.routes.ts` | Connects registered endpoints to controllers |
| `user.controller.ts` | Handles HTTP input and responses |
| `user.schema.ts` | Defines Zod validation and response schemas |
| `user.service.ts` | Implements business rules |
| `user.repository.ts` | Reads and writes database records |
| `dto/` | Defines request and response types |
| `mappers/` | Converts internal data to public response fields |
| `queries/` | Builds supported database queries |
| `policies/` | Implements feature access rules |

Other modules contain the parts they need; not every module has every folder. `src/core/http/endpoint-registry.ts` defines endpoint methods, paths, access, validation, audit, cache, and rate-limit policies. Read `DEVELOPER-GUIDE.md` before adding endpoints.

### Why there are two scripts folders

**Root `scripts/` supports Docker services:**

| File | What it does | Used when |
| --- | --- | --- |
| `mysql-entrypoint.sh` | Prepares startup before invoking the official MySQL entrypoint | Starting the MySQL stack |
| `mysql-init-user.sh` | Sets the app account's password with server-side quoting | Initializing MySQL |
| `minio.Dockerfile` | Builds the local S3-compatible server and client from pinned official source | Using local MinIO |
| `init-bucket.sh` | Creates the configured upload bucket | Starting local MinIO |
| `otel-collector.yaml` | Configures collection of traces and metrics | Using the telemetry collector |

**`src/scripts/` contains application commands:** seeding, CRUD generation/registration, OpenAPI generation, the email worker, and orphan-upload cleanup. For example, `npm run make:crud product` creates a feature scaffold; you still define its business fields, database model, and permissions. Both folders contain working files.

</details>

## Customize your setup

Keep settings in `.env` and restart/redeploy after changes. Generated escaping preserves quotes, dollar signs, backslashes, spaces, and Unicode; do not rewrite it by hand.

| Need | Option |
| --- | --- |
| Framework | `--template`, `-t` |
| Database | `--database postgresql` or `--database mysql` |
| Feature preset | `--preset minimal`, `--preset auth-rbac`, or `--preset full` |
| Custom feature list | `--features auth,rbac,audit,redis,uploads,notifications,email-worker,otel` |
| Remaining defaults without prompts | `--yes`, `-y` |
| Manual or container setup | `--mode manual` or `--mode docker` |
| Files only | `--no-install` |
| Different host/manual API port | `--port 4000` |
| Database connection settings | `--db-host`, `--db-port`, `--db-name`, `--db-user` |
| Shared quota and cache | `--redis` or `--no-redis` |
| Upload storage | `--storage local` or `--storage s3` |
| S3 host/container connections | `--s3-endpoint`, `--s3-docker-endpoint` |
| S3 settings | `--s3-region`, `--s3-bucket`, `--s3-access-key` |
| Go import/module path | `--go-module` |
| Spring Boot Java namespace | `--java-package` |
| Complete help or installed version | `--help`, `--version` |

Without Redis, the CLI configures the single-instance memory limiter and disables its cache. Redis provides a shared limiter and cache. Local uploads do not need S3. Selecting the local S3 fixture enables its Compose profile; a remote S3 provider does not start that fixture. For multiple replicas, follow the framework guide's shared Redis configuration.

For automated credentials use the `RIDHUAN_DB_PASSWORD` and `RIDHUAN_S3_SECRET_KEY` environment variables. Passwords are not command arguments. Newline and NUL characters are rejected. MySQL also receives a separate generated root password.

<details>
<summary>Default service ports and option aliases</summary>

| Framework | API host / container | PostgreSQL host | Redis host | Local S3 host |
| --- | --- | --- | --- | --- |
| Express / NestJS | 3000 / 3000 | 5432 | 6379 | 9000 |
| Go | 8080 / 8080 | 5432 | 6379 | 9000 |
| ASP.NET Core | 5080 / 8080 | 55432 | 56379 | 19000 (S3Mock) |
| FastAPI | 8000 / 8000 | 5432 | 6379 | 9000 |
| Spring Boot | 8080 / 8080 | 5432 | 6379 | 9000 |
| Laravel | 8000 / 8080 | 5432 | 6379 | 9000 |

MySQL defaults to host port 3306 for every framework. Development database, Redis, and S3 ports bind to localhost. Change conflicting host ports when running several projects. `--port` changes the host/manual API port; container HTTP stays fixed.

Template aliases: `express`, `ts`, `nest`, `go`, `net`, `csharp`, `python`, `py`, `spring`, `java`, `php`. PostgreSQL also accepts `postgres` and `pg`.

</details>

### Common questions

<details>
<summary>Can I generate into an existing folder?</summary>

The target must be empty and must not be a symlink. The CLI rejects a nonempty destination to protect existing files.

</details>

<details>
<summary>What if dependency installation fails?</summary>

Generated files and secrets are preserved. The CLI prints a recovery command. Fix the tool/dependency issue, then follow that command and `GETTING-STARTED.md`.

</details>

<details>
<summary>Can I switch PostgreSQL to MySQL by editing .env?</summary>

Choose the database when generating. The project records that choice and rejects a provider mismatch. Editing `.env` does not convert tables or data; an existing app needs a reviewed database export/import or migration process.

</details>

<details>
<summary>Is every implementation file explained individually?</summary>

The guides explain the main structure, configuration, and development workflows. They are not a line-by-line description of every implementation file. Use the folder map and module pattern above to locate the relevant code.

</details>

## Where to read next

Inside your generated project:

| Document | Read it when… |
| --- | --- |
| `GETTING-STARTED.md` | You want to install and run the app using your choices |
| `README.md` | You need framework configuration and startup details |
| `DEVELOPER-GUIDE.md` (Express) | You want to add endpoints or understand module contracts |
| `docs/REFERENCE.md` | You need detailed configuration, contracts, and implementation reasoning |
| `docs/HARDENING-UPGRADE.md` | You are upgrading existing data or configuring sessions, SSE, workers, retention, or telemetry |
| Running `/docs` | You need API requests, responses, and access requirements |

Browse the bundled guides here:

[Express](templates/express-typescript/README.md) · [Express developer guide](templates/express-typescript/DEVELOPER-GUIDE.md) · [NestJS](templates/nestjs/README.md) · [Go](templates/golang/README.md) · [ASP.NET Core](templates/dotnet/README.md) · [FastAPI](templates/fastapi/README.md) · [Spring Boot](templates/springboot/README.md) · [Laravel](templates/laravel/README.md)

Email delivery is at least once: a crash after SMTP accepts an email can cause duplicate delivery. Cleanup is a separate command, not part of HTTP startup; inspect its dry run before applying deletions. Detailed settings follow each framework's actual contracts.

## For maintainers

<details>
<summary>Build, verify, and package this CLI</summary>

From `create-ridhuan-backend/`:

```sh
npm ci
npm run prepare:templates
npm run build
npm test
npm pack
```

`npm pack` also prepares templates and builds through its prepack hook. It creates the archive; it does not publish. Release snapshots require clean source repositories and record source commits and per-file hashes. `--allow-dirty` is for local development snapshots only.

Set `CLI_TARBALL` to a specific archive path to verify that artifact. Examples:

```sh
node scripts/verify-consumer.mjs express-typescript postgresql --runtime
node scripts/verify-compose.mjs express-typescript postgresql
```

Consumer checks install the archive outside the checkout and generate a project. `--runtime` additionally exercises a real database and API. Compose checks exercise the containerized app and dependencies. Use any template ID and either database.

| CI platform | Configured coverage |
| --- | --- |
| Linux | Fourteen consumers including database/API runtime, plus fourteen Compose stacks |
| Windows | Fourteen native/package/generator consumers |
| macOS | Six native consumers: FastAPI, Spring Boot, and Laravel with both databases |

Jobs use the run's shared immutable package. This describes configured coverage; check the actual run for passing results. It does not establish production deployment, capacity, or recovery.

For the hardening inventory and collected stages:

```sh
npm run test:hardening:plan
npm run test:hardening -- --stage all
```

Diagnostics live in OS TEMP outside the npm payload. Fixtures use owned project labels and clean their own Docker resources. The Spring runtime harness also uses Python 3.13 and JDK 25/keytool for client and TLS verification.

Evidence: [testing task](https://github.com/RidhuanDEV/backend-modular/blob/main/docs/BACKEND-HARDENING-TEST-TASK.md) · [original five frameworks](https://github.com/RidhuanDEV/backend-modular/blob/main/docs/BACKEND-HARDENING-TEST-RESULTS.md) · [Spring Boot](https://github.com/RidhuanDEV/backend-modular/blob/main/docs/SPRING-BOOT-JAVA-VERIFICATION.md) · [Laravel](https://github.com/RidhuanDEV/backend-modular/blob/main/docs/LARAVEL-PHP-VERIFICATION.md).

Version bumps and npm publication need separate release authorization. Do not publish development snapshots.

</details>

MIT © RidhuanDEV

## Maintainer formatting

From the repository root, install each backend development toolchain and build the CLI first. These commands format or check all seven source repositories. Diagnostics and an aggregate report are written to the OS temporary directory; failures do not skip independent backends.

```sh
npm --prefix create-ridhuan-backend run format:backends
npm --prefix create-ridhuan-backend run format:backends:check
```

Use `-- --only nestjs` (or `express`, `golang`, `dotnet`, `fastapi`, `springboot`, `laravel`) to select a backend. Refresh local bundled templates with `npm --prefix create-ridhuan-backend run prepare:templates -- --allow-dirty`. Prepare release snapshots from committed source without `--allow-dirty`.

### Readable source layout

Prettier uses 80 columns for TypeScript and pure PHP (PHP plugin); Ruff uses 88, CSharpier uses 100, Java uses google-java-format, and Go uses gofmt. Install Laravel formatter dependencies with `npm ci --ignore-scripts` and restore CSharpier with `dotnet tool restore --tool-manifest dotnet-tools.json` in its source repository. Larger payloads should be written with one field per line. Width targets cannot guarantee wrapping every short array, string or comment.

## Plan a module in a generated project

From the project root with the updated CLI on PATH, preview a module and then write its implementation checklist.

```sh
create-ridhuan-backend module add PaymentHistory --dry-run
create-ridhuan-backend module add PaymentHistory
```

The preview is JSON. The second command creates only `docs/module-PaymentHistory.md`. Use a PascalCase name with 2–48 ASCII letters or digits. Existing plans are protected even when their names differ only in case. The CLI reads `backend-template.json` and checks the guide, so no saved CLI configuration is needed.

Full Express, NestJS, Laravel, FastAPI and Spring Boot projects receive native commands for manual review. NestJS uses a suggested plural folder name. Check irregular plurals yourself. Go, ASP.NET Core and Rust use manual steps. In a reduced project, follow the private example in a separate full project. The default mode never executes project scripts, registers routes or runs migrations.

For a trusted, complete project with dependencies installed, preview the native action with `create-ridhuan-backend module add PaymentHistory --native --dry-run`. Remove `--dry-run` only in an isolated checkout with the server stopped. This runs project code, including build steps for NestJS and Spring Boot. Native generators may edit multiple files, register protected handlers or create migration drafts. Review the diff before starting the service. No migration is applied by this command. A failed native tool may leave partial changes. Inspect them before retrying.

## Migrating an existing 1.8.8 project

Reconstruct the selection from the original project and preview it with `--dry-run`. Generate a separate project with `--save-config --no-install` before using `--regenerate`. Keep existing migrations, user code and secrets separate. Test the reviewed changes against a restored database before rollout. The source repository includes the full guide in `docs/MIGRATING-TO-V2.md`.
