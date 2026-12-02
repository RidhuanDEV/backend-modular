package com.example.backend;

import static org.junit.jupiter.api.Assertions.*;

import java.sql.*;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.containers.JdbcDatabaseContainer;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;

class SchemaTest {
  @ParameterizedTest
  @ValueSource(strings = {"postgresql", "mysql"})
  void nativeUpgradePreservesData(String provider) throws Exception {
    try (JdbcDatabaseContainer<?> container =
        provider.equals("mysql")
            ? new MySQLContainer("mysql:8.4")
            : new PostgreSQLContainer("postgres:18")) {
      container.withLabel(
          "ridhuan.test.owner",
          Objects.requireNonNullElse(
              System.getenv("SPRING_TEST_OWNER"), "spring-native-" + UUID.randomUUID()));
      container.start();
      var first =
          Flyway.configure()
              .dataSource(container.getJdbcUrl(), container.getUsername(), container.getPassword())
              .locations("classpath:db/migration/" + provider)
              .target("1")
              .load();
      first.migrate();
      // @feature:auth:start
      UUID user = UUID.randomUUID();
      // @feature:rbac:start
      UUID role = UUID.randomUUID();
      // @feature:rbac:end
      try (var connection =
          DriverManager.getConnection(
              container.getJdbcUrl(), container.getUsername(), container.getPassword())) {
        boolean seededWithRole = false;
        // @feature:rbac:start
        seededWithRole = true;
        try (var statement =
            connection.prepareStatement(
                "INSERT INTO roles(id,name,created_at,updated_at) VALUES(?,?,?,?)")) {
          statement.setObject(1, provider.equals("mysql") ? role.toString() : role);
          statement.setString(2, "fixture");
          statement.setTimestamp(3, Timestamp.from(Instant.now()));
          statement.setTimestamp(4, Timestamp.from(Instant.now()));
          statement.executeUpdate();
        }
        try (var statement =
            connection.prepareStatement(
                "INSERT INTO app_users(id,email,password,role_id,created_at,updated_at) VALUES(?,?,?,?,?,?)")) {
          statement.setObject(1, provider.equals("mysql") ? user.toString() : user);
          statement.setString(2, "fixture@example.com");
          statement.setString(3, "unchanged-hash");
          statement.setObject(4, provider.equals("mysql") ? role.toString() : role);
          statement.setTimestamp(5, Timestamp.from(Instant.now()));
          statement.setTimestamp(6, Timestamp.from(Instant.now()));
          statement.executeUpdate();
        }
        // @feature:rbac:end
        if (!seededWithRole) {
          try (var statement =
              connection.prepareStatement(
                  "INSERT INTO app_users(id,email,password,created_at,updated_at) VALUES(?,?,?,?,?)")) {
            statement.setObject(1, provider.equals("mysql") ? user.toString() : user);
            statement.setString(2, "fixture@example.com");
            statement.setString(3, "unchanged-hash");
            statement.setTimestamp(4, Timestamp.from(Instant.now()));
            statement.setTimestamp(5, Timestamp.from(Instant.now()));
            statement.executeUpdate();
          }
        }
      }
      // @feature:auth:end
      var current =
          Flyway.configure()
              .dataSource(container.getJdbcUrl(), container.getUsername(), container.getPassword())
              .locations("classpath:db/migration/" + provider)
              .load();
      int expectedMigrations = 1;
      // @feature:auth:start
      expectedMigrations++;
      // @feature:auth:end
      // @feature:email-worker:start
      expectedMigrations++;
      // @feature:email-worker:end
      assertEquals(expectedMigrations, current.migrate().migrationsExecuted);
      assertEquals(0, current.migrate().migrationsExecuted);
      current.validate();
      try (var connection =
              DriverManager.getConnection(
                  container.getJdbcUrl(), container.getUsername(), container.getPassword());
          var statement = connection.createStatement()) {
        // @feature:auth:start
        try (var rows = statement.executeQuery("SELECT password FROM app_users")) {
          assertTrue(rows.next());
          assertEquals("unchanged-hash", rows.getString(1));
        }
        // @feature:auth:end
        // @feature:rbac:start
        assertThrows(SQLException.class, () -> statement.executeUpdate("DELETE FROM roles"));
        // @feature:rbac:end
        var tables = new java.util.ArrayList<String>();
        // @feature:auth:start
        tables.add("refresh_families");
        tables.add("refresh_tokens");
        // @feature:auth:end
        // @feature:notifications:start
        tables.add("notification_counters");
        tables.add("notifications");
        // @feature:notifications:end
        // @feature:email-worker:start
        tables.add("email_jobs");
        // @feature:email-worker:end
        // @feature:audit:start
        tables.add("activity_logs");
        // @feature:audit:end
        // @feature:uploads:start
        tables.add("stored_files");
        // @feature:uploads:end
        for (String table : tables)
          try (var rows = statement.executeQuery("SELECT COUNT(*) FROM " + table)) {
            assertTrue(rows.next());
            assertEquals(0, rows.getLong(1));
          }
      }
    }
  }
}
