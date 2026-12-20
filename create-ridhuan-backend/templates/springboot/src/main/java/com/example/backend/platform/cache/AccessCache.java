package com.example.backend.platform.cache;

import com.example.backend.config.Settings;
import java.util.Objects;
import java.util.Optional;
// @feature:rbac:start
import java.util.Set;
// @feature:rbac:end
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.ObjectMapper;

/** Access facts shared by every instance. Endpoints marked {@code live} never read from here. */
@Component
public final class AccessCache {
  public record ActiveUser(
      // @feature:rbac:start
      UUID roleId,
      // @feature:rbac:end
      UUID id) {
    public ActiveUser {
      // @feature:rbac:start
      Objects.requireNonNull(roleId);
      // @feature:rbac:end
      Objects.requireNonNull(id);
    }
  }

  // @feature:rbac:start
  public record RoleGrants(Set<String> permissions) {
    public RoleGrants {
      permissions = Set.copyOf(permissions);
    }
  }

  private static final UUID ALL_ROLES = new UUID(0, 0);
  // @feature:rbac:end

  private final boolean enabled;
  private final AccessEntries<ActiveUser> users;
  // @feature:rbac:start
  private final AccessEntries<RoleGrants> roles;

  // @feature:rbac:end

  public AccessCache(Settings settings, StringRedisTemplate redis, ObjectMapper mapper) {
    enabled = settings.bool("CACHE_ENABLED", false);
    int lifetime = settings.accessCacheSeconds();
    String prefix = settings.text("REDIS_NAMESPACE", "backend") + ":access:v1";
    users = new AccessEntries<>(redis, mapper, prefix + ":user", ActiveUser.class, lifetime, false);
    // @feature:rbac:start
    // Renaming or deleting one permission can affect any role, so all roles share a marker.
    roles = new AccessEntries<>(redis, mapper, prefix + ":role", RoleGrants.class, lifetime, true);
    // @feature:rbac:end
  }

  public Optional<ActiveUser> user(UUID id, Supplier<Optional<ActiveUser>> load) {
    return enabled ? users.get(id, load) : load.get();
  }

  public void clearUser(UUID id) {
    if (enabled) afterCommit(() -> users.clear(id));
  }

  // @feature:rbac:start
  public Set<String> permissions(UUID role, Supplier<Set<String>> load) {
    if (!enabled) return load.get();
    return roles
        .get(role, () -> Optional.of(new RoleGrants(load.get())))
        .map(RoleGrants::permissions)
        .orElseGet(Set::of);
  }

  public void clearRoles() {
    if (enabled) afterCommit(() -> roles.clear(ALL_ROLES));
  }

  // @feature:rbac:end

  /** Clearing before the commit would let another instance cache the old rows again. */
  private static void afterCommit(Runnable clear) {
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      clear.run();
      return;
    }
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCommit() {
            clear.run();
          }
        });
  }
}
