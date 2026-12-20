package com.example.backend.platform.cache;

import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Supplier;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Caches access facts until they change. Every entry stores the marker that was current before its
 * database read, and {@link #clear} replaces the marker. A slow request therefore cannot write old
 * access back after an administrator's change. The lifetime only matters when clear cannot reach
 * Redis.
 */
final class AccessEntries<T> {
  private static final Logger LOG = LoggerFactory.getLogger(AccessEntries.class);
  private static final int CLEAR_ATTEMPTS = 3;
  private static final long PAUSE_NANOS = Duration.ofSeconds(1).toNanos();
  // Markers outlive every entry written under an older marker.
  private static final Duration MARKER_GRACE = Duration.ofMinutes(5);

  private record Entry(String marker, JsonNode value) {}

  private final StringRedisTemplate redis;
  private final ObjectMapper mapper;
  private final String prefix;
  private final Class<T> type;
  private final int lifetimeSeconds;
  private final boolean sharedMarker;
  private final ConcurrentHashMap<String, FutureTask<Optional<T>>> loading =
      new ConcurrentHashMap<>();
  private volatile long pausedUntil = System.nanoTime();

  AccessEntries(
      StringRedisTemplate redis,
      ObjectMapper mapper,
      String prefix,
      Class<T> type,
      int lifetimeSeconds,
      boolean sharedMarker) {
    this.redis = redis;
    this.mapper = mapper;
    this.prefix = prefix;
    this.type = type;
    this.lifetimeSeconds = lifetimeSeconds;
    this.sharedMarker = sharedMarker;
  }

  Optional<T> get(UUID id, Supplier<Optional<T>> load) {
    if (System.nanoTime() - pausedUntil < 0) return load.get();
    String marker;
    String stored;
    try {
      List<@Nullable String> found =
          redis.opsForValue().multiGet(List.of(markerKey(id), valueKey(id)));
      if (found == null || found.size() != 2) return load.get();
      marker = text(found.get(0));
      stored = text(found.get(1));
    } catch (RuntimeException unavailable) {
      // Never grant access from a failed read. Skip Redis briefly so an outage adds little delay.
      pausedUntil = System.nanoTime() + PAUSE_NANOS;
      LOG.warn("Access cache unavailable; using database");
      return load.get();
    }
    Optional<T> cached = parse(stored, marker);
    if (cached.isPresent()) return cached;

    // The marker is part of the key, so nobody joins a read that began before a change.
    String key = id + ":" + marker;
    var mine = new FutureTask<>(() -> fill(id, marker, load));
    FutureTask<Optional<T>> running = loading.putIfAbsent(key, mine);
    if (running != null) return join(running);
    try {
      mine.run();
    } finally {
      loading.remove(key, mine);
    }
    return join(mine);
  }

  /** Call after the transaction commits. The change is already saved, so this never throws. */
  void clear(UUID id) {
    Duration lifetime = MARKER_GRACE.plusSeconds(lifetimeSeconds);
    for (int attempt = 1; attempt <= CLEAR_ATTEMPTS; attempt++) {
      try {
        redis.opsForValue().set(markerKey(id), UUID.randomUUID().toString(), lifetime);
        return;
      } catch (RuntimeException unavailable) {
        LOG.error(
            "Access cache could not be cleared; attempt={} staleForAtMostSeconds={}",
            attempt,
            lifetimeSeconds);
      }
    }
  }

  private Optional<T> fill(UUID id, String marker, Supplier<Optional<T>> load) {
    Optional<T> value = load.get();
    // Missing users are not cached: only a positive answer is worth repeating.
    if (value.isEmpty()) return value;
    int spread = ThreadLocalRandom.current().nextInt(lifetimeSeconds / 10 + 1);
    try {
      String entry = mapper.writeValueAsString(new Entry(marker, mapper.valueToTree(value.get())));
      redis.opsForValue().set(valueKey(id), entry, Duration.ofSeconds(lifetimeSeconds - spread));
    } catch (RuntimeException unavailable) {
      LOG.warn("Access cache write failed");
    }
    return value;
  }

  private Optional<T> parse(String stored, String marker) {
    if (stored.isEmpty()) return Optional.empty();
    try {
      Entry entry = mapper.readValue(stored, Entry.class);
      if (!marker.equals(entry.marker())) return Optional.empty();
      return Optional.of(mapper.treeToValue(entry.value(), type));
    } catch (RuntimeException malformed) {
      return Optional.empty();
    }
  }

  private static <T> Optional<T> join(FutureTask<Optional<T>> running) {
    try {
      return running.get();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("Interrupted while loading access", interrupted);
    } catch (ExecutionException failed) {
      if (failed.getCause() instanceof RuntimeException cause) throw cause;
      throw new IllegalStateException("Access could not be loaded", failed);
    }
  }

  private static String text(@Nullable String value) {
    return value == null ? "" : value;
  }

  private String markerKey(UUID id) {
    return prefix + ":marker:" + (sharedMarker ? "all" : id.toString());
  }

  private String valueKey(UUID id) {
    return prefix + ":value:" + id;
  }
}
