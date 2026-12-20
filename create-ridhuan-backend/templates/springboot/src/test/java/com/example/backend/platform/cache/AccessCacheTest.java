package com.example.backend.platform.cache;

import static org.junit.jupiter.api.Assertions.*;

import com.example.backend.config.Settings;
import com.example.backend.platform.cache.AccessCache.ActiveUser;
import com.example.backend.platform.endpoint.EndpointRegistry;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.testcontainers.containers.GenericContainer;
import tools.jackson.databind.json.JsonMapper;

class AccessCacheTest {
  private static final Set<String> GRANTED = Set.of("manage_users");
  private static final Set<String> REVOKED = Set.of();

  private static Settings settings() {
    var env = new MockEnvironment();
    env.setProperty("DB_PASSWORD", "fixture-password");
    env.setProperty("JWT_SECRET", "fixture-only-jwt-secret-of-32-bytes");
    env.setProperty("CACHE_ENABLED", "true");
    return new Settings(env);
  }

  private static LettuceConnectionFactory connect(String host, int port) {
    var client =
        LettuceClientConfiguration.builder().commandTimeout(Duration.ofMillis(500)).build();
    var factory =
        new LettuceConnectionFactory(new RedisStandaloneConfiguration(host, port), client);
    factory.afterPropertiesSet();
    factory.start();
    return factory;
  }

  private static AccessCache cache(LettuceConnectionFactory factory) {
    var redis = new StringRedisTemplate(factory);
    redis.afterPropertiesSet();
    return new AccessCache(settings(), redis, JsonMapper.builder().build());
  }

  @Test
  void endpointsThatChangeAccessReadTheDatabase() throws Exception {
    var registry = new EndpointRegistry(settings(), JsonMapper.builder().build());
    Set<String> modules = Set.of("user", "role", "permission");
    for (var policy : registry.all()) {
      String module = policy.id().split("\\.", -1)[0];
      boolean changes = !policy.method().equals("GET") && modules.contains(module);
      assertEquals(changes, policy.live(), policy.id());
    }
  }

  @Test
  @Timeout(90)
  void changesReachOtherInstancesAndOldReadsCannotRestoreAccess() throws Exception {
    try (var container = new GenericContainer<>("redis:8-alpine")) {
      container
          .withExposedPorts(6379)
          .withLabel(
              "ridhuan.test.owner",
              Objects.requireNonNullElse(
                  System.getenv("SPRING_TEST_OWNER"), "spring-native-" + UUID.randomUUID()))
          .start();
      var factory = connect(container.getHost(), container.getMappedPort(6379));
      // A cold first connection can exceed the command timeout and pause the cache.
      for (int i = 0; i < 20 && !ready(factory); i++) pause();
      try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
        AccessCache first = cache(factory);
        AccessCache second = cache(factory);
        UUID role = UUID.randomUUID();
        var database = new AtomicReference<>(GRANTED);

        // A read that began before a change must not restore access or be joined afterwards.
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        Future<Set<String>> slow =
            threads.submit(
                () ->
                    first.permissions(
                        role,
                        () -> {
                          Set<String> read = Objects.requireNonNull(database.get());
                          entered.countDown();
                          await(release);
                          return read;
                        }));
        await(entered);
        second.clearRoles();
        database.set(REVOKED);
        assertEquals(REVOKED, first.permissions(role, () -> read(database)));
        release.countDown();
        assertEquals(GRANTED, slow.get());
        assertEquals(REVOKED, second.permissions(role, () -> read(database)));
        // The entry is cached now, so only clearing shows the next change.
        database.set(GRANTED);
        assertEquals(REVOKED, first.permissions(role, () -> read(database)));
        second.clearRoles();
        assertEquals(GRANTED, first.permissions(role, () -> read(database)));

        // Concurrent requests share one database read.
        first.clearRoles();
        var reads = new AtomicInteger();
        List<Future<Set<String>>> callers = new ArrayList<>();
        for (int i = 0; i < 20; i++)
          callers.add(
              threads.submit(
                  () ->
                      first.permissions(
                          role,
                          () -> {
                            reads.incrementAndGet();
                            pause();
                            return GRANTED;
                          })));
        for (var caller : callers) assertEquals(GRANTED, caller.get());
        assertEquals(1, reads.get());

        // Removed users are not cached.
        UUID id = UUID.randomUUID();
        assertTrue(second.user(id, Optional::empty).isEmpty());
        var user = new ActiveUser(role, id);
        assertEquals(Optional.of(user), second.user(id, () -> Optional.of(user)));
        assertEquals(Optional.of(user), first.user(id, Optional::empty));
        first.clearUser(id);
        assertTrue(second.user(id, Optional::empty).isEmpty());
      } finally {
        factory.destroy();
      }
    }
  }

  @Test
  @Timeout(30)
  void outageReadsTheDatabase() {
    var factory = connect("127.0.0.1", 1);
    try {
      AccessCache down = cache(factory);
      UUID role = UUID.randomUUID();
      assertEquals(GRANTED, down.permissions(role, () -> GRANTED));
      assertEquals(REVOKED, down.permissions(role, () -> REVOKED));
      assertDoesNotThrow(down::clearRoles);
    } finally {
      factory.destroy();
    }
  }

  private static Set<String> read(AtomicReference<Set<String>> database) {
    return Objects.requireNonNull(database.get());
  }

  private static boolean ready(LettuceConnectionFactory factory) {
    try (var connection = factory.getConnection()) {
      return connection.ping() != null;
    } catch (RuntimeException cold) {
      return false;
    }
  }

  private static void pause() {
    try {
      Thread.sleep(200);
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
    }
  }

  private static void await(CountDownLatch latch) {
    try {
      assertTrue(latch.await(10, TimeUnit.SECONDS));
    } catch (InterruptedException interrupted) {
      throw new AssertionError(interrupted);
    }
  }
}
