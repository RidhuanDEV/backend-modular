package com.example.backend;

import com.example.backend.config.DotenvInitializer;
import com.example.backend.operations.OfflineCommands;
import java.util.Map;
import java.util.TimeZone;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.core.env.MapPropertySource;

@SpringBootApplication
public class BackendApplication {
  static int connectionTimeoutMs(String mode) {
    return "migrate".equals(mode) ? 10_000 : 2_000;
  }

  public static void main(String[] args) throws Exception {
    TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
    if (OfflineCommands.run(args)) return;
    SpringApplication application = new SpringApplication(BackendApplication.class);
    application.addListeners(new DotenvInitializer());
    application.addInitializers(
        context -> {
          var environment = context.getEnvironment();
          if (environment.getProperty("app.mode", "http").equals("migrate")) {
            environment
                .getPropertySources()
                .addFirst(
                    new MapPropertySource(
                        "migrationOwner", Map.of("spring.jpa.hibernate.ddl-auto", "none")));
          }
        });
    String mode = OfflineCommands.mode(args);
    application.setDefaultProperties(
        Map.of(
            "app.jdbc-acquire-timeout-ms",
            connectionTimeoutMs(mode),
            "spring.main.web-application-type",
            mode.equals("http") ? "servlet" : "none",
            "spring.jpa.hibernate.ddl-auto",
            mode.equals("migrate") ? "none" : "validate"));
    application.run(args);
  }
}
