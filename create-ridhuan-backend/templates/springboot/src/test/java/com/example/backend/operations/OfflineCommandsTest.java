package com.example.backend.operations;

import static org.junit.jupiter.api.Assertions.*;

import com.example.backend.BackendApplication;
import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.PosixFileAttributeView;
import java.nio.file.attribute.PosixFilePermissions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class OfflineCommandsTest {
  @TempDir Path sandbox;

  @Test
  void initializationCreatesPrivateEnvironmentOnceForBothProviders() throws IOException {
    for (String provider : new String[] {"postgresql", "mysql"}) {
      Path root = Files.createDirectory(sandbox.resolve(provider));
      String example = provider.equals("mysql") ? ".env.mysql.example" : ".env.example";
      Files.writeString(
          root.resolve(example), "DB_PROVIDER=" + provider + "\nPORT=8080\nJWT_SECRET=fixture\n");

      OfflineCommands.initialize(root, new String[] {"--db.provider=" + provider, "--port=9410"});

      Path environment = root.resolve(".env");
      if (Files.getFileStore(root).supportsFileAttributeView(PosixFileAttributeView.class)) {
        assertEquals(
            PosixFilePermissions.fromString("rw-------"),
            Files.getPosixFilePermissions(environment));
      }
      String content = Files.readString(environment);
      assertTrue(content.contains("PORT=9410"));
      assertTrue(content.contains("DB_PROVIDER=" + provider));
      assertThrows(
          FileAlreadyExistsException.class,
          () -> OfflineCommands.initialize(root, new String[] {"--db.provider=" + provider}));
      assertEquals(content, Files.readString(environment));
    }
  }

  @Test
  void generatorRestoresAllOutputsAfterLateWriteFailureAndAllowsRetry() throws IOException {
    Path root = sandbox.toRealPath();
    Path javaRoot =
        root.resolve(
            "src/main/java/" + BackendApplication.class.getPackageName().replace('.', '/'));
    Path enumFile = javaRoot.resolve("platform/endpoint/EndpointId.java");
    Files.createDirectories(enumFile.getParent());
    String enumText = "enum EndpointId { LIVE(\"live\");\n private final String wire;\n}\n";
    Files.writeString(enumFile, enumText);
    Path runtime = root.resolve("src/main/resources/contracts/endpoints.json");
    Path published = root.resolve("contracts/endpoints.json");
    String manifest = "{\"operations\":[]}\n";
    for (Path path : new Path[] {runtime, published}) {
      Files.createDirectories(path.getParent());
      Files.writeString(path, manifest);
    }
    Path postgres =
        Files.createDirectories(root.resolve("src/main/resources/db/migration/postgresql"));
    Path mysql = Files.createDirectories(root.resolve("src/main/resources/db/migration/mysql"));
    Path existing = postgres.resolve("V1__existing.sql");
    Files.writeString(existing, "-- Existing migration\n");
    Path feature = javaRoot.resolve("paymenthistory");
    String[] arguments = {"--module.name=PaymentHistory"};
    var failing =
        new ModuleFiles(
            root,
            (from, to) -> {
              if (to.equals(published)) throw new IOException("fixture write failure");
              Files.move(
                  from, to, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            });

    try (var lock = failing.lock()) {
      assertThrows(FileAlreadyExistsException.class, failing::lock);
      IOException failure =
          assertThrows(IOException.class, () -> OfflineCommands.generate(root, arguments, failing));
      assertEquals("fixture write failure", failure.getMessage());
      assertEquals(0, failure.getSuppressed().length);
    }
    assertFalse(Files.exists(root.resolve(".backend-module.lock")));
    assertEquals(enumText, Files.readString(enumFile));
    assertEquals(manifest, Files.readString(runtime));
    assertEquals(manifest, Files.readString(published));
    assertEquals("-- Existing migration\n", Files.readString(existing));
    assertFalse(Files.exists(feature));
    assertFalse(Files.exists(postgres.resolve("V2__paymenthistorys.sql")));
    assertFalse(Files.exists(mysql.resolve("V1__paymenthistorys.sql")));

    var writer = new ModuleFiles(root);
    try (var lock = writer.lock()) {
      OfflineCommands.generate(root, arguments, writer);
    }
    assertTrue(Files.isRegularFile(feature.resolve("PaymentHistoryEntity.java")));
    assertTrue(Files.isRegularFile(postgres.resolve("V2__paymenthistorys.sql")));
    assertTrue(Files.isRegularFile(mysql.resolve("V1__paymenthistorys.sql")));
    assertTrue(Files.readString(enumFile).contains("PAYMENT_HISTORY_LIST"));
    assertTrue(Files.readString(runtime).contains("paymenthistory.list"));
    assertEquals(Files.readString(runtime), Files.readString(published));
  }
}
