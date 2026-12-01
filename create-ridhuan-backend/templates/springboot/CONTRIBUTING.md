# Contributing

Read [AGENTS.md](AGENTS.md) and [README.md](README.md) before opening a pull request.

## Workflow

1. Create a focused topic branch from `main`.
2. Preserve strict Java 25 typing (`-Xlint:unchecked,rawtypes`, `-Werror`, Error Prone, NullAway) and explicit response records.
3. Update `contracts/endpoints.json`, `EndpointRegistry`, and OpenAPI annotations together when modifying HTTP routes.
4. Add new Flyway migrations under both `src/main/resources/db/migration/postgresql` and `src/main/resources/db/migration/mysql`; never rewrite released migration SQL.
5. Never commit `.env`, credentials, local upload data, or build artifacts (`target/`).

## Verification

```sh
./mvnw spotless:check
./mvnw test -Dtest=CoreTest
```

For full PostgreSQL/MySQL and Docker verification, see [docs/TESTING.md](docs/TESTING.md) and state clearly in your PR which checks ran and which were not executed locally.
