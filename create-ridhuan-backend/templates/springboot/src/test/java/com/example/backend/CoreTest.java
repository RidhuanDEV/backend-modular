package com.example.backend;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.example.backend.auth.*;
import com.example.backend.config.Settings;
import com.example.backend.notifications.*;
import com.example.backend.operations.DocsController;
import com.example.backend.platform.audit.AuditService;
import com.example.backend.platform.cache.UserCache;
import com.example.backend.platform.endpoint.*;
import com.example.backend.platform.http.*;
import com.example.backend.platform.jobs.Db;
import com.example.backend.platform.observability.Telemetry;
import com.example.backend.platform.ratelimit.Quota;
import com.example.backend.platform.security.Access;
import com.example.backend.platform.storage.LocalStorage;
import com.example.backend.platform.time.Zones;
import com.example.backend.roles.*;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import io.micrometer.observation.ObservationRegistry;
import java.io.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;
import org.apache.tomcat.util.net.NioEndpoint;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.method.HandlerMethod;
import tools.jackson.databind.json.JsonMapper;

class CoreTest {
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

  @Test
  void passwordsAndHash() {
    assertEquals("a@example.com", Passwords.email(" A@EXAMPLE.COM "));
    assertThrows(RuntimeException.class, () -> Passwords.validate("日本語".repeat(9)));
    assertDoesNotThrow(() -> Passwords.validate("a".repeat(72)));
    assertEquals(64, AuthService.hash("opaque").length());
    assertNotEquals(AuthService.hash("a"), AuthService.hash("b"));
  }

  @Test
  void rejectInvalidConfiguration() {
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("DB_PROVIDER", "sqlite")));
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("CACHE_ENABLED", "1")));
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("APP_INSTANCE_COUNT", "2")));
    assertThrows(IllegalArgumentException.class, () -> settings(Map.of("DB_NAME", "bad;sql")));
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
  }

  @Test
  void endpointOverrides() throws Exception {
    var mapper = JsonMapper.builder().build();
    assertEquals(
        EndpointId.values().length, new EndpointRegistry(settings(Map.of()), mapper).all().size());
    for (String invalid :
        List.of(
            "{\"unknown\":{}}",
            "{\"health.get\":{\"audit\":\"required\"}}",
            "{\"auth.login\":{\"cache\":\"read\"}}",
            "{\"notification.stream\":{\"cache\":\"read\"}}",
            "{\"auth.login\":{\"unknown\":true}}"))
      assertThrows(
          RuntimeException.class,
          () -> new EndpointRegistry(settings(Map.of("ENDPOINT_POLICIES_JSON", invalid)), mapper));
  }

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

  @Test
  void refreshCookieTransportKeepsTokenOutOfJsonAndRequiresHeader() {
    assertThrows(
        IllegalArgumentException.class,
        () ->
            new RefreshCookies(
                settings(
                    Map.of("REFRESH_COOKIE_SAMESITE", "none", "REFRESH_COOKIE_SECURE", "false"))));
    var body = new RefreshCookies(settings(Map.of()));
    var tokens = new AuthDto.Tokens("access", "opaque-refresh");
    var plain = new org.springframework.mock.web.MockHttpServletResponse();
    assertEquals("opaque-refresh", body.issue(plain, tokens).refreshToken());
    assertNull(plain.getHeader("Set-Cookie"));
    var cookies =
        new RefreshCookies(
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
            new RefreshCookies(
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
        new RefreshCookies(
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

  @Test
  void docsModuleSpecBlockedWhenDocsDisabled() throws Exception {
    Settings disabled = settings(Map.of("DOCS_ENABLED", "false"));
    var mapper = JsonMapper.builder().build();
    var registry = new EndpointRegistry(disabled, mapper);
    var metrics = new SimpleMeterRegistry();
    var telemetry = new Telemetry(ObservationRegistry.NOOP, disabled);
    var quota = new Quota(disabled, mock(StringRedisTemplate.class), Clock.systemUTC(), telemetry);
    var interceptor = new PolicyInterceptor(registry, mock(Access.class), quota, metrics, disabled);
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

  @Test
  void roleServiceTrimsSystemNamesBeforeGuard() {
    var repository = mock(RoleRepository.class);
    var audit = mock(AuditService.class);
    var access = mock(Access.class);
    var db = mock(Db.class);
    var cache = mock(UserCache.class);
    UUID actor = UUID.randomUUID();
    when(access.actor()).thenReturn(actor);
    var service = new RoleService(repository, audit, access, Clock.systemUTC(), db, cache);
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

  @Test
  void sseEmitsProxyHeadersAndEnforcesPerUserCap() {
    var notificationService = mock(NotificationService.class);
    when(notificationService.cursor(any(), any())).thenReturn(0L);
    when(notificationService.batch(any(), anyLong(), anyBoolean())).thenReturn(List.of());
    var socket = mock(NioEndpoint.NioSocketWrapper.class);
    when(socket.getLock()).thenReturn(new ReentrantLock());
    var transport = mock(StreamTransport.class);
    when(transport.bind(any())).thenReturn(new StreamConnection(socket));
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
}
