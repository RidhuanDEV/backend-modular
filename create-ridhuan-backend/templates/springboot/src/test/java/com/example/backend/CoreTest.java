package com.example.backend;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.example.backend.config.Settings;
// @feature:notifications:start
import com.example.backend.notifications.*;
// @feature:notifications:end
import com.example.backend.operations.DocsController;
// @feature:rbac && audit:start
import com.example.backend.platform.audit.AuditService;
// @feature:rbac && audit:end
// @feature:rbac && redis:start
import com.example.backend.platform.cache.UserCache;
// @feature:rbac && redis:end
import com.example.backend.platform.endpoint.*;
import com.example.backend.platform.http.*;
// @feature:rbac:start
import com.example.backend.platform.jobs.Db;
// @feature:rbac:end
// @feature:otel:start
import com.example.backend.platform.observability.Telemetry;
// @feature:otel:end
import com.example.backend.platform.ratelimit.Quota;
// @feature:auth:start
import com.example.backend.platform.security.Access;
// @feature:auth:end
// @feature:uploads:start
import com.example.backend.platform.storage.LocalStorage;
// @feature:uploads:end
import com.example.backend.platform.time.Zones;
// @feature:rbac:start
import com.example.backend.roles.*;
// @feature:rbac:end
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
// @feature:otel:start
import io.micrometer.observation.ObservationRegistry;
// @feature:otel:end
// @feature:uploads:start
import java.io.*;
// @feature:uploads:end
import java.nio.file.*;
import java.time.*;
import java.util.*;
// @feature:notifications:start
import java.util.concurrent.locks.ReentrantLock;
import org.apache.tomcat.util.net.NioEndpoint;
// @feature:notifications:end
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
// @feature:redis:start
import org.springframework.data.redis.core.StringRedisTemplate;
// @feature:redis:end
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
// @feature:notifications:start
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
// @feature:notifications:end
import org.springframework.web.method.HandlerMethod;
import tools.jackson.databind.json.JsonMapper;

class CoreTest {
  @Test
  void onlyMigrationGetsAnExtendedJdbcLoginBudget() {
    assertEquals(10_000, BackendApplication.connectionTimeoutMs("migrate"));
    for (String mode : List.of("http", "email-worker", "seed", "other")) {
      assertEquals(2_000, BackendApplication.connectionTimeoutMs(mode));
    }
  }

  @TempDir Path temp;

  private Settings settings(Map<String, String> overrides) {
    var env =
        new MockEnvironment()
            .withProperty("DB_PASSWORD", "test-only-password")
            .withProperty("JWT_SECRET", "test-only-secret-32-bytes-minimum-value");
    overrides.forEach(env::withProperty);
    return new Settings(env);
  }

  @Test
  void dotenvQuotingAndRedactedMalformedEntry() throws Exception {
    Files.writeString(
        temp.resolve(".env"),
        "SINGLE='fixture-$-\\'日本'\nDOUBLE=\"fixture\\\\path\\\"quoted\\$literal\"\nLITERAL=RIDHUAN_QUOTED_0\n");
    var env = com.example.backend.config.LocalEnvironment.load(temp);
    assertEquals("fixture-$-'日本", env.get("SINGLE"));
    assertEquals("fixture\\path\"quoted$literal", env.get("DOUBLE"));
    assertEquals("RIDHUAN_QUOTED_0", env.get("LITERAL"));
    Files.writeString(temp.resolve(".env"), "SECRET=\"private-value\n");
    var failure =
        assertThrows(
            IllegalArgumentException.class,
            () -> com.example.backend.config.LocalEnvironment.load(temp));
    assertFalse(failure.toString().contains("private-value"));
  }

  // @feature:notifications:start
  @Test
  void notificationBooleanDefaultsWithoutAcceptingNullOrCoercion() {
    var mapper = JsonMapper.builder().build();
    String fields =
        "\"recipientId\":\"" + UUID.randomUUID() + "\",\"title\":\"title\",\"body\":\"body\"";
    assertFalse(
        mapper
            .readValue(
                "{" + fields + "}", com.example.backend.notifications.NotificationDto.Create.class)
            .sendEmail());
    assertTrue(
        mapper
            .readValue(
                "{" + fields + ",\"sendEmail\":true}",
                com.example.backend.notifications.NotificationDto.Create.class)
            .sendEmail());
    for (String invalid : List.of("null", "\"true\"", "1"))
      assertThrows(
          RuntimeException.class,
          () ->
              mapper.readValue(
                  "{" + fields + ",\"sendEmail\":" + invalid + "}",
                  com.example.backend.notifications.NotificationDto.Create.class));
  }

  // @feature:notifications:end

  // @feature:auth:start
  @Test
  void passwordsAndHash() {
    assertEquals("a@example.com", com.example.backend.auth.Passwords.email(" A@EXAMPLE.COM "));
    assertThrows(
        RuntimeException.class, () -> com.example.backend.auth.Passwords.validate("日本語".repeat(9)));
    assertDoesNotThrow(() -> com.example.backend.auth.Passwords.validate("a".repeat(72)));
    assertEquals(64, com.example.backend.auth.AuthService.hash("opaque").length());
    assertNotEquals(
        com.example.backend.auth.AuthService.hash("a"),
        com.example.backend.auth.AuthService.hash("b"));
  }

  // @feature:auth:end

  @Test
  void rejectInvalidConfiguration() {
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("DB_PROVIDER", "sqlite")));
    // @feature:redis:start
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("CACHE_ENABLED", "1")));
    // @feature:redis:end
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("APP_INSTANCE_COUNT", "2")));
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("DB_NAME", "bad;sql")));
    // @feature:auth:start
    assertThrows(
        IllegalArgumentException.class,
        () -> settings(Map.of("APP_ENV", "production", "ADMIN_PASSWORD", "change-me")));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            settings(
                Map.of(
                    "APP_ENV",
                    "production",
                    "CORS_ORIGINS",
                    "https://app.example.com",
                    "ADMIN_PASSWORD",
                    "REPLACE-THIS-PASSWORD")));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            settings(
                Map.of(
                    "APP_ENV",
                    "production",
                    "CORS_ORIGINS",
                    "https://app.example.com",
                    "ADMIN_PASSWORD",
                    "StrongProdPassword!123",
                    "JWT_SECRET",
                    "EXAMPLE-ONLY-SECRET-32-BYTES-MIN-VALUE")));
    for (var lifetimes :
        List.of(
            Map.of("REFRESH_TOKEN_IDLE_DAYS", "0"),
            Map.of("REFRESH_TOKEN_ABSOLUTE_DAYS", "0"),
            Map.of("REFRESH_TOKEN_IDLE_DAYS", "31", "REFRESH_TOKEN_ABSOLUTE_DAYS", "30")))
      assertThrows(IllegalArgumentException.class, () -> settings(lifetimes));
    var custom =
        settings(Map.of("REFRESH_TOKEN_IDLE_DAYS", "7", "REFRESH_TOKEN_ABSOLUTE_DAYS", "14"));
    assertEquals(java.time.Duration.ofDays(7), custom.refreshIdle());
    assertEquals(java.time.Duration.ofDays(14), custom.refreshAbsolute());
    assertEquals(java.time.Duration.ofDays(90), settings(Map.of()).refreshAbsolute());
    // @feature:auth:end
  }

  @Test
  void endpointOverrides() throws Exception {
    var mapper = JsonMapper.builder().build();
    assertEquals(
        EndpointId.values().length, new EndpointRegistry(settings(Map.of()), mapper).all().size());
    List<String> invalids =
        new ArrayList<>(List.of("{\"unknown\":{}}", "{\"health.get\":{\"audit\":\"required\"}}"));
    // @feature:auth:start
    invalids.add("{\"auth.login\":{\"cache\":\"read\"}}");
    invalids.add("{\"auth.login\":{\"unknown\":true}}");
    // @feature:auth:end
    // @feature:notifications:start
    invalids.add("{\"notification.stream\":{\"cache\":\"read\"}}");
    // @feature:notifications:end
    for (String invalid : invalids)
      assertThrows(
          RuntimeException.class,
          () -> new EndpointRegistry(settings(Map.of("ENDPOINT_POLICIES_JSON", invalid)), mapper));
  }

  // @feature:uploads:start
  @Test
  void localStorageOwnsPaths() throws Exception {
    var storage = new LocalStorage(settings(Map.of("UPLOAD_DIR", temp.toRealPath().toString())));
    String key = UUID.randomUUID().toString();
    storage.put(key, new ByteArrayInputStream("data".getBytes()), 4, "text/plain");
    try (var input = storage.open(key)) {
      assertEquals("data", new String(input.readAllBytes()));
    }
    assertThrows(IOException.class, () -> storage.open("../outside"));
    assertThrows(
        IOException.class,
        () -> storage.put(key, new ByteArrayInputStream(new byte[1]), 1, "text/plain"));
    assertEquals("data", Files.readString(temp.resolve(key)));
    var visited = new ArrayList<String>();
    storage.visitOlderThan(
        Instant.now().plusSeconds(60),
        object -> {
          visited.add(object.key());
          return false;
        });
    assertEquals(List.of(key), visited);
    storage.delete(key);
    assertFalse(Files.exists(temp.resolve(key)));
  }

  // @feature:uploads:end

  @Test
  void timeZonesDoNotChangeStorageInstant() {
    Instant value = Instant.parse("2026-01-01T00:00:00Z");
    assertEquals(7, Zones.present(value, "WIB").getHour());
    assertEquals(8, Zones.present(value, "WITA").getHour());
    assertEquals(9, Zones.present(value, "WIT").getHour());
    assertEquals(value, Zones.present(value, "America/New_York").toInstant());
    assertNotEquals(
        Zones.present(value, "America/New_York").getOffset(),
        Zones.present(Instant.parse("2026-07-01T00:00:00Z"), "America/New_York").getOffset());
  }

  // @feature:auth:start
  @Test
  void refreshCookieTransportKeepsTokenOutOfJsonAndRequiresHeader() {
    assertThrows(
        IllegalArgumentException.class,
        () ->
            new com.example.backend.auth.RefreshCookies(
                settings(
                    Map.of("REFRESH_COOKIE_SAMESITE", "none", "REFRESH_COOKIE_SECURE", "false"))));
    var body = new com.example.backend.auth.RefreshCookies(settings(Map.of()));
    var tokens = new com.example.backend.auth.AuthDto.Tokens("access", "opaque-refresh");
    var plain = new org.springframework.mock.web.MockHttpServletResponse();
    assertEquals("opaque-refresh", body.issue(plain, tokens).refreshToken());
    assertNull(plain.getHeader("Set-Cookie"));
    var cookies =
        new com.example.backend.auth.RefreshCookies(
            settings(
                Map.of("REFRESH_TOKEN_TRANSPORT", "cookie", "REFRESH_COOKIE_SECURE", "false")));
    var response = new org.springframework.mock.web.MockHttpServletResponse();
    assertNull(cookies.issue(response, tokens).refreshToken());
    String header = Objects.requireNonNull(response.getHeader("Set-Cookie"));
    assertTrue(header.startsWith("refresh_token=opaque-refresh"));
    assertTrue(header.contains("HttpOnly"));
    assertTrue(header.contains("Path=/api/auth"));
    assertTrue(header.contains("SameSite=Lax"));
    var request = new org.springframework.mock.web.MockHttpServletRequest();
    assertEquals(
        400,
        assertThrows(
                com.example.backend.platform.http.ApiException.class,
                () -> cookies.token(request, null))
            .status());
    request.setCookies(new jakarta.servlet.http.Cookie("refresh_token", "opaque-refresh"));
    // Browsers attach cookies automatically, so a bare cross-site POST must fail.
    assertEquals(
        403,
        assertThrows(
                com.example.backend.platform.http.ApiException.class,
                () -> cookies.token(request, null))
            .status());
    request.addHeader("X-Requested-With", "fetch");
    assertEquals("opaque-refresh", cookies.token(request, null));
    assertEquals("from-body", cookies.token(request, "from-body"));
    var cleared = new org.springframework.mock.web.MockHttpServletResponse();
    cookies.clear(cleared);
    assertTrue(Objects.requireNonNull(cleared.getHeader("Set-Cookie")).contains("Max-Age=0"));

    assertThrows(
        IllegalArgumentException.class,
        () ->
            new com.example.backend.auth.RefreshCookies(
                settings(
                    Map.of(
                        "APP_ENV",
                        "production",
                        "CORS_ORIGINS",
                        "https://app.example.com",
                        "ADMIN_PASSWORD",
                        "StrongProdPassword!123",
                        "JWT_SECRET",
                        "prod-unique-random-secret-32-bytes-minimum",
                        "REFRESH_COOKIE_SAMESITE",
                        "lax",
                        "REFRESH_COOKIE_SECURE",
                        "false"))));
    var sevenDayCookies =
        new com.example.backend.auth.RefreshCookies(
            settings(
                Map.of(
                    "REFRESH_TOKEN_TRANSPORT",
                    "cookie",
                    "REFRESH_COOKIE_SECURE",
                    "false",
                    "REFRESH_TOKEN_IDLE_DAYS",
                    "7")));
    var sevenDayResponse = new MockHttpServletResponse();
    sevenDayCookies.issue(sevenDayResponse, tokens);
    assertTrue(
        Objects.requireNonNull(sevenDayResponse.getHeader("Set-Cookie"))
            .contains("Max-Age=604800"));
  }

  // @feature:auth:end

  @Test
  void docsModuleSpecBlockedWhenDocsDisabled() throws Exception {
    Settings disabled = settings(Map.of("DOCS_ENABLED", "false"));
    var mapper = JsonMapper.builder().build();
    var registry = new EndpointRegistry(disabled, mapper);
    var metrics = new SimpleMeterRegistry();
    // @feature:otel:start
    var telemetry = new Telemetry(ObservationRegistry.NOOP, disabled);
    // @feature:otel:end
    var quota =
        new Quota(
            disabled,
            // @feature:redis:start
            mock(StringRedisTemplate.class),
            // @feature:redis:end
            Clock.systemUTC()
            // @feature:otel:start
            ,
            telemetry
            // @feature:otel:end
            );
    var interceptor =
        new PolicyInterceptor(
            registry,
            // @feature:auth:start
            mock(Access.class),
            // @feature:auth:end
            quota,
            metrics,
            disabled);
    var method =
        DocsController.class.getMethod(
            "module", String.class, jakarta.servlet.http.HttpServletRequest.class);
    var handler = new HandlerMethod(mock(DocsController.class), method);
    var request = new MockHttpServletRequest("GET", "/docs/specs/auth.json");
    var response = new MockHttpServletResponse();
    ApiException failure =
        assertThrows(ApiException.class, () -> interceptor.preHandle(request, response, handler));
    assertEquals(404, failure.status());
  }

  // @feature:rbac:start
  @Test
  void roleServiceTrimsSystemNamesBeforeGuard() {
    var repository = mock(RoleRepository.class);
    // @feature:audit:start
    var audit = mock(AuditService.class);
    // @feature:audit:end
    var access = mock(Access.class);
    var db = mock(Db.class);
    // @feature:redis:start
    var cache = mock(UserCache.class);
    // @feature:redis:end
    UUID actor = UUID.randomUUID();
    when(access.actor()).thenReturn(actor);
    var service =
        new RoleService(
            repository,
            // @feature:audit:start
            audit,
            // @feature:audit:end
            access,
            Clock.systemUTC(),
            db
            // @feature:redis:start
            ,
            cache
            // @feature:redis:end
            );
    assertEquals(
        403,
        assertThrows(ApiException.class, () -> service.create(new RoleDto.Create("  ADMIN  ")))
            .status());
    assertEquals(
        403,
        assertThrows(ApiException.class, () -> service.create(new RoleDto.Create(" user ")))
            .status());
    var created = service.create(new RoleDto.Create("  EDITOR  "));
    assertEquals("EDITOR", created.name());
  }

  // @feature:rbac:end

  // @feature:notifications:start
  @Test
  void sseEmitsProxyHeadersAndEnforcesPerUserCap() {
    var notificationService = mock(NotificationService.class);
    when(notificationService.cursor(
            org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
        .thenReturn(0L);
    when(notificationService.batch(org.mockito.ArgumentMatchers.any(), anyLong(), anyBoolean()))
        .thenReturn(List.of());
    var socket = mock(NioEndpoint.NioSocketWrapper.class);
    when(socket.getLock()).thenReturn(new ReentrantLock());
    var transport = mock(StreamTransport.class);
    when(transport.bind(org.mockito.ArgumentMatchers.any()))
        .thenReturn(new StreamConnection(socket));
    var streams =
        new NotificationStreams(
            notificationService, Clock.systemUTC(), transport, new SimpleMeterRegistry());
    var access = mock(Access.class);
    var controller = new NotificationController(notificationService, streams, access);
    UUID userA = UUID.randomUUID();
    UUID userB = UUID.randomUUID();
    Instant expiry = Instant.now().plusSeconds(600);
    try {
      Jwt jwtA =
          Jwt.withTokenValue("tok-a")
              .header("alg", "HS256")
              .subject(userA.toString())
              .expiresAt(expiry)
              .build();
      SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwtA));
      when(access.actor()).thenReturn(userA);

      var firstResponse = new MockHttpServletResponse();
      assertNotNull(controller.stream(null, new MockHttpServletRequest(), firstResponse));
      assertEquals("no", firstResponse.getHeader("X-Accel-Buffering"));
      assertEquals("no-cache, no-transform", firstResponse.getHeader("Cache-Control"));

      assertNotNull(
          controller.stream(null, new MockHttpServletRequest(), new MockHttpServletResponse()));

      ApiException capped =
          assertThrows(
              ApiException.class,
              () ->
                  controller.stream(
                      null, new MockHttpServletRequest(), new MockHttpServletResponse()));
      assertEquals(429, capped.status());

      Jwt jwtB =
          Jwt.withTokenValue("tok-b")
              .header("alg", "HS256")
              .subject(userB.toString())
              .expiresAt(expiry)
              .build();
      SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwtB));
      when(access.actor()).thenReturn(userB);
      assertNotNull(
          controller.stream(null, new MockHttpServletRequest(), new MockHttpServletResponse()));
    } finally {
      SecurityContextHolder.clearContext();
      streams.shutdown();
    }
  }
  // @feature:notifications:end
}
