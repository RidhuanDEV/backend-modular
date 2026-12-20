package com.example.backend.users;

import com.example.backend.auth.Passwords;
// @feature:audit:start
import com.example.backend.platform.audit.AuditService;
import com.example.backend.platform.audit.AuditService.Snapshot;
// @feature:audit:end
// @feature:redis:start
import com.example.backend.platform.cache.UserCache;
// @feature:redis:end
// @feature:audit || redis:start
import com.example.backend.platform.endpoint.EndpointId;
// @feature:audit || redis:end
// @feature:redis:start
import com.example.backend.platform.endpoint.EndpointRegistry;
// @feature:redis:end
import com.example.backend.platform.http.*;
import com.example.backend.platform.security.Access;
// @feature:rbac:start
import com.example.backend.roles.RoleService;
// @feature:rbac:end
import java.time.Clock;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {
  private static final Set<String> SORT_FIELDS = Set.of("email", "createdAt", "updatedAt");

  private final UserRepository repository;
  // @feature:rbac:start
  private final RoleService roles;
  // @feature:rbac:end
  private final Access access;
  // @feature:audit:start
  private final AuditService audit;
  // @feature:audit:end
  private final PasswordEncoder passwords;
  private final Clock clock;
  // @feature:redis:start
  private final UserCache cache;
  private final EndpointRegistry policies;

  // @feature:redis:end

  public UserService(
      UserRepository repository,
      // @feature:rbac:start
      RoleService roles,
      // @feature:rbac:end
      Access access,
      // @feature:audit:start
      AuditService audit,
      // @feature:audit:end
      PasswordEncoder passwords,
      Clock clock
          // @feature:redis:start
          ,
      UserCache cache,
      EndpointRegistry policies
      // @feature:redis:end
      ) {
    // @feature:redis:start
    this.policies = policies;
    // @feature:redis:end
    this.repository = repository;
    // @feature:rbac:start
    this.roles = roles;
    // @feature:rbac:end
    this.access = access;
    // @feature:audit:start
    this.audit = audit;
    // @feature:audit:end
    this.passwords = passwords;
    this.clock = clock;
    // @feature:redis:start
    this.cache = cache;
    // @feature:redis:end
  }

  public Api.Success<List<UserDto.Projection>> list(UserDto.Query q) {
    if (q.page() < 1
        || q.limit() < 1
        || q.limit() > 100
        || q.page() > Integer.MAX_VALUE / q.limit() // the row offset must fit an int
        || !Set.of("asc", "desc").contains(q.orderBy())
        || !SORT_FIELDS.contains(q.sortBy())
        || q.search().length() > 255) throw new ApiException(400, "Invalid list query");
    Set<String> allowedFields = new HashSet<>(Set.of("id", "email"));
    // @feature:rbac:start
    allowedFields.add("roleId");
    // @feature:rbac:end
    if (!q.fields().isBlank())
      for (String field : q.fields().split(","))
        if (!allowedFields.contains(field.trim())) throw new ApiException(400, "Invalid field");
    // @feature:redis:start
    String key = cache.key(access.actor(), q);
    var cached =
        policies.get(EndpointId.USER_LIST).cache() == EndpointRegistry.Cache.read
            ? cache.get(key)
            : null;
    if (cached != null) return cached;
    // @feature:redis:end
    Sort ordering =
        Sort.by(q.orderBy().equals("asc") ? Sort.Direction.ASC : Sort.Direction.DESC, q.sortBy())
            .and(Sort.by("id"));
    Specification<UserEntity> specification =
        (root, query, builder) ->
            builder.and(
                builder.isNull(root.get("deletedAt")),
                builder.like(
                    builder.lower(root.get("email")),
                    "%"
                        + q.search()
                            .toLowerCase(Locale.ROOT)
                            .replace("\\", "\\\\")
                            .replace("%", "\\%")
                            .replace("_", "\\_")
                        + "%",
                    '\\'));
    var page = repository.findAll(specification, PageRequest.of(q.page() - 1, q.limit(), ordering));
    // @feature:rbac:start
    var roleMap =
        roles.many(page.getContent().stream().map(user -> user.roleId).distinct().toList());
    // @feature:rbac:end
    Set<String> defaultFields = new HashSet<>(Set.of("id", "email", "createdAt", "updatedAt"));
    // @feature:rbac:start
    defaultFields.add("roleId");
    defaultFields.add("role");
    // @feature:rbac:end
    Set<String> selected =
        q.fields().isBlank()
            ? defaultFields
            : new HashSet<>(Arrays.stream(q.fields().split(",")).map(String::trim).toList());
    var result =
        new Api.Success<>(
            true,
            page.getContent().stream()
                .map(
                    user -> {
                      // @feature:rbac:start
                      var role = Objects.requireNonNull(roleMap.get(user.roleId));
                      // @feature:rbac:end
                      return new UserDto.Projection(
                          selected.contains("id") ? user.id : null,
                          selected.contains("email") ? user.email : null,
                          // @feature:rbac:start
                          selected.contains("roleId") ? user.roleId : null,
                          selected.contains("role")
                              ? new UserDto.Role(
                                  role.id(),
                                  role.name(),
                                  role.permissions().stream()
                                      .map(RoleDtoLink -> RoleDtoLink.permission())
                                      .toList())
                              : null,
                          // @feature:rbac:end
                          selected.contains("createdAt") ? user.createdAt : null,
                          selected.contains("updatedAt") ? user.updatedAt : null);
                    })
                .toList(),
            new Api.Pagination(
                q.page(),
                q.limit(),
                page.getTotalElements(),
                page.getTotalPages(),
                page.hasNext(),
                page.hasPrevious()));
    // @feature:redis:start
    if (policies.get(EndpointId.USER_LIST).cache() == EndpointRegistry.Cache.read)
      cache.put(key, result);
    // @feature:redis:end
    return result;
  }

  public UserDto.Response get(UUID id) {
    return dto(entity(id));
  }

  @Transactional
  public UserDto.Response create(UserDto.Create input) {
    Passwords.validate(input.password());
    // @feature:rbac:start
    roles.entity(input.roleId());
    access.within(access.actor(), input.roleId());
    // @feature:rbac:end
    UserEntity e = new UserEntity();
    e.id = UUID.randomUUID();
    e.email = Passwords.email(input.email());
    e.password = passwords.encode(input.password());
    // @feature:rbac:start
    e.roleId = input.roleId();
    // @feature:rbac:end
    e.createdAt = clock.instant();
    e.updatedAt = e.createdAt;
    repository.saveAndFlush(e);
    // @feature:audit:start
    audit.write(EndpointId.USER_CREATE, access.actor(), "CREATE", e.id, null, snapshot(e));
    // @feature:audit:end
    // @feature:redis:start
    cache.invalidate();
    // @feature:redis:end
    return dto(e);
  }

  @Transactional
  public UserDto.Response update(UUID id, UserDto.Update input) {
    UserEntity e = entity(id);
    // @feature:rbac:start
    access.within(access.actor(), e.roleId);
    // @feature:rbac:end
    // @feature:audit:start
    Snapshot before = snapshot(e);
    // @feature:audit:end
    // @feature:rbac:start
    UUID role = input.roleId();
    Runnable holders = () -> {};
    if (role != null) {
      roles.entity(role);
      access.within(access.actor(), role);
      if (!role.equals(e.roleId)) {
        holders = access.guardSystemPermissionHolders();
        e.roleId = role;
        access.revokeSessions(id);
      }
    }
    // @feature:rbac:end
    if (input.email() != null) e.email = Passwords.email(input.email());
    e.updatedAt = clock.instant();
    repository.flush();
    // @feature:rbac:start
    holders.run();
    // @feature:rbac:end
    // @feature:audit:start
    audit.write(EndpointId.USER_UPDATE, access.actor(), "UPDATE", id, before, snapshot(e));
    // @feature:audit:end
    // @feature:redis:start
    cache.invalidate();
    access.userChanged(id);
    // @feature:redis:end
    return dto(e);
  }

  @Transactional
  public void delete(UUID id) {
    UserEntity e = repository.lock(id).orElseThrow(ApiException::missing);
    if (e.deletedAt != null) throw ApiException.missing();
    if (id.equals(access.actor())) throw ApiException.denied();
    // @feature:rbac:start
    access.within(access.actor(), e.roleId);
    Runnable holders = access.guardSystemPermissionHolders();
    // @feature:rbac:end
    access.revokeSessions(id);
    e.deletedAt = clock.instant();
    e.updatedAt = e.deletedAt;
    repository.flush();
    // @feature:rbac:start
    holders.run();
    // @feature:rbac:end
    // @feature:audit:start
    audit.write(EndpointId.USER_DELETE, access.actor(), "DELETE", id, snapshot(e), null);
    // @feature:audit:end
    // @feature:redis:start
    cache.invalidate();
    access.userChanged(id);
    // @feature:redis:end
  }

  public UserEntity entity(UUID id) {
    UserEntity e = repository.findById(id).orElseThrow(ApiException::missing);
    if (e.deletedAt != null) throw ApiException.missing();
    return e;
  }

  private UserDto.Response dto(UserEntity e) {
    // @feature:rbac:start
    var role = roles.dto(roles.entity(e.roleId));
    // @feature:rbac:end
    return new UserDto.Response(
        e.id,
        e.email,
        // @feature:rbac:start
        e.roleId,
        new UserDto.Role(
            role.id(), role.name(), role.permissions().stream().map(v -> v.permission()).toList()),
        // @feature:rbac:end
        e.createdAt,
        e.updatedAt);
  }

  // @feature:audit:start
  private Snapshot snapshot(UserEntity e) {
    UUID roleId = null;
    // @feature:rbac:start
    roleId = e.roleId;
    // @feature:rbac:end
    return new Snapshot(e.id, roleId, null, null, null);
  }
  // @feature:audit:end
}
