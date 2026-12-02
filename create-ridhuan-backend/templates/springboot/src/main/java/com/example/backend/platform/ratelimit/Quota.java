package com.example.backend.platform.ratelimit;

import com.example.backend.config.Settings;
import com.example.backend.platform.endpoint.EndpointRegistry.Rate;
import com.example.backend.platform.http.ApiException;
// @feature:otel:start
import com.example.backend.platform.observability.Telemetry;
// @feature:otel:end
import com.github.benmanes.caffeine.cache.*;
import java.time.Clock;
import java.time.Duration;
// @feature:redis:start
import java.util.List;
// @feature:redis:end
import java.util.concurrent.atomic.AtomicLong;
// @feature:redis:start
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
// @feature:redis:end
import org.springframework.stereotype.Component;

@Component
public final class Quota {
  private record Window(long slot, AtomicLong used) {}

  private final Cache<String, Window> windows =
      Caffeine.newBuilder().maximumSize(100000).expireAfterAccess(Duration.ofHours(1)).build();
  private final Settings settings;
  // @feature:redis:start
  private final StringRedisTemplate redis;
  // @feature:redis:end
  private final Clock clock;
  // @feature:otel:start
  private final Telemetry telemetry;
  // @feature:otel:end
  // @feature:redis:start
  private static final DefaultRedisScript<Long> SCRIPT =
      new DefaultRedisScript<>(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n",
          Long.class);

  // @feature:redis:end

  public Quota(
      Settings settings,
      // @feature:redis:start
      StringRedisTemplate redis,
      // @feature:redis:end
      Clock clock
          // @feature:otel:start
          ,
      Telemetry telemetry
      // @feature:otel:end
      ) {
    // @feature:otel:start
    this.telemetry = telemetry;
    // @feature:otel:end
    this.settings = settings;
    // @feature:redis:start
    this.redis = redis;
    // @feature:redis:end
    this.clock = clock;
  }

  public boolean ready() {
    // @feature:redis:start
    if (settings.rateStore() == Settings.RateStore.redis) {
      try {
        return "PONG"
            .equals(
                redis.execute(
                    (org.springframework.data.redis.core.RedisCallback<String>) c -> c.ping()));
      } catch (RuntimeException e) {
        return false;
      }
    }
    // @feature:redis:end
    return true;
  }

  public void consume(Rate group, String identity) {
    String prefix =
        group == Rate.publicGroup ? "PUBLIC" : group.name().toUpperCase(java.util.Locale.ROOT);
    int seconds = settings.integer("RATE_" + prefix + "_WINDOW_SECONDS", 60, 1, 3600),
        max =
            settings.integer("RATE_" + prefix + "_MAX", group == Rate.auth ? 30 : 300, 1, 10000000);
    long slot = clock.instant().getEpochSecond() / seconds;
    String key = group.name() + ":" + identity;
    long count = resolveCount(group, key, slot, seconds);
    if (count > max) throw new ApiException(429, "Too many requests");
  }

  private long resolveCount(Rate group, String key, long slot, int seconds) {
    // @feature:redis:start
    if (settings.rateStore() == Settings.RateStore.redis) {
      try {
        java.util.function.Supplier<Long> exec =
            () ->
                redis.execute(
                    SCRIPT,
                    List.of(
                        settings.text("REDIS_NAMESPACE", "backend") + ":quota:" + key + ":" + slot),
                    Integer.toString(seconds * 1000));
        Long result = null;
        // @feature:otel:start
        result = telemetry.observe(Telemetry.Operation.redis_mutation, exec);
        // @feature:otel:end
        if (result == null) result = exec.get();
        if (result == null) throw new IllegalStateException("No quota result");
        return result;
      } catch (RuntimeException e) {
        if (group == Rate.auth) throw new ApiException(503, "Service unavailable");
        return local(key, slot);
      }
    }
    // @feature:redis:end
    return local(key, slot);
  }

  private long local(String key, long slot) {
    Window window =
        windows
            .asMap()
            .compute(
                key,
                (k, old) ->
                    old == null || old.slot() != slot ? new Window(slot, new AtomicLong()) : old);
    return java.util.Objects.requireNonNull(window).used().incrementAndGet();
  }
}
