# Spring Boot module guidebook

## Start

Read the [README](../README.md) and [codebase map](../AGENTS.md#codebase-map). For a CLI project, verify the provider and features in `backend-template.json`, retain the private `.env` and follow `GETTING-STARTED.md`. Locate the Java package containing `BackendApplication.java` under `src/main/java/`. All Java paths below are relative to that package.

Use a disposable **full** project with JDK 25 for this exercise. The example uses authentication, RBAC and audit. If those features are absent, create a separate project with `--preset full`. Use synthetic records, an isolated database and the bundled Maven wrapper. On Windows use `.\mvnw.cmd` in place of `./mvnw`.

## PaymentHistory walkthrough

The goal is a read-only history for a permitted user who owns the requested record. Start with the offline generator. It creates a five-action CRUD example with a sample `name` field. Use that field as a synthetic label and keep these draft endpoints offline during development.

```sh
./mvnw -B -DskipTests package
java -jar target/app.jar --app.mode=generate-module --module.name=PaymentHistory
```

1. Under `paymenthistory/`, inspect `PaymentHistoryEntity.java`, `PaymentHistoryRepository.java`, `PaymentHistoryDto.java`, `PaymentHistoryService.java`, `PaymentHistoryController.java` and `package-info.java`. The generator lowercases the name and appends a literal `s`, so the collection is **`/api/paymenthistorys`**, the table is `paymenthistorys` and the permission is `manage_paymenthistorys`. Repeating the command should fail with `Module already registered`. Verify the working tree remains unchanged.
2. Compare the new `PAYMENT_HISTORY_LIST` and `PAYMENT_HISTORY_GET` constants in `platform/endpoint/EndpointId.java` with the IDs `paymenthistory.list` and `paymenthistory.get` in both `contracts/endpoints.json` and `src/main/resources/contracts/endpoints.json`. Keep the two contract copies synchronized. For read-only history, remove the create, update and delete operations together from the controller, service, enum and both inventories. Keep `@EndpointPolicy` on each read.
3. Inspect the Flyway drafts under `src/main/resources/db/migration/postgresql/` and `src/main/resources/db/migration/mysql/`. Both end in `__paymenthistorys.sql`. Their version numbers are calculated independently. Before first use add a required `owner_id` with the same type as the user ID in each provider, plus an index on `(owner_id, id)`. Map this column to a UUID property named `ownerId` in the entity. Each draft inserts the permission. Grant it explicitly to the exercise role.
4. Declare `java.util.Optional<PaymentHistoryEntity> findByIdAndOwnerId(UUID id, UUID ownerId);` on `PaymentHistoryRepository`. Replace the generated detail method in `PaymentHistoryService` with the following. It uses the existing `Access`, `ApiException` and DTO mapper.

```java
@Transactional(readOnly = true)
public PaymentHistoryDto.Response get(UUID id) {
  access.require("manage_paymenthistorys");
  return repository.findByIdAndOwnerId(id, access.actor())
      .map(this::dto)
      .orElseThrow(ApiException::missing);
}
```

Replace the generated `findAll()` list as well. Enforce the same permission and query by the authenticated owner before ordering and paging. Cap the page size at 100. Never take the owner from incoming JSON or query parameters. Preserve the controller's `Api.Success.of` envelope and expose only the public DTO fields.

## Verification

Build a new JAR after modifying Java sources and resources. Run the migration only after verifying the target database. Use a fresh isolated instance for each provider. The integration suite needs Docker.

```sh
./mvnw -B test
./mvnw -B -DskipTests package
java -jar target/app.jar --app.mode=migrate
java -jar target/app.jar --app.mode=http
```

Add an HTTP integration test with two owners and synthetic rows. Verify anonymous access returns 401, a missing permission returns 403, and an authorized owner receives 200. An authorized non-owner and a missing UUID must both return 404. Assert an empty list for an owner without rows, check pagination limits, and ensure another user's records cannot appear. Compare OpenAPI with both endpoint inventories and confirm no write operations remain. Repeat on PostgreSQL and MySQL.

## Operations

Check `/health`, `/live` and `/ready` on the configured port. Diagnose failed startup by checking Flyway versions and endpoint inventory parity. Use request IDs to trace failures without logging tokens, credentials or personal data. Stop the local JVM with Ctrl+C. To roll back a deployment, revoke the new grant, restore the previous compatible JAR and retain the additive schema. Use a new migration for data corrections. Never change an applied Flyway checksum to hide drift.
