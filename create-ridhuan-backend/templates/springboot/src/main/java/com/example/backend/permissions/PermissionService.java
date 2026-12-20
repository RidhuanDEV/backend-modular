package com.example.backend.permissions;

// @feature:audit:start
import com.example.backend.platform.audit.AuditService;
import com.example.backend.platform.audit.AuditService.Snapshot;
// @feature:audit:end
// @feature:redis:start
import com.example.backend.platform.cache.UserCache;
// @feature:redis:end
// @feature:audit:start
import com.example.backend.platform.endpoint.EndpointId;
// @feature:audit:end
import com.example.backend.platform.http.ApiException;
import com.example.backend.platform.security.Access;
import java.time.Clock;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PermissionService {
  private final PermissionRepository repository;
  // @feature:audit:start
  private final AuditService audit;
  // @feature:audit:end
  private final Access access;
  private final Clock clock;
  // @feature:redis:start
  private final UserCache cache;

  // @feature:redis:end

  public PermissionService(
      PermissionRepository repository,
      // @feature:audit:start
      AuditService audit,
      // @feature:audit:end
      Access access,
      Clock clock
          // @feature:redis:start
          ,
      UserCache cache
      // @feature:redis:end
      ) {
    this.repository = repository;
    // @feature:redis:start
    this.cache = cache;
    // @feature:redis:end
    // @feature:audit:start
    this.audit = audit;
    // @feature:audit:end
    this.access = access;
    this.clock = clock;
  }

  public List<PermissionDto.Response> list() {
    return repository.findAll().stream().map(this::dto).toList();
  }

  public PermissionDto.Response get(UUID id) {
    return dto(entity(id));
  }

  @Transactional
  public PermissionDto.Response create(PermissionDto.Create input) {
    Access.notSystemName(Access.SYSTEM_PERMISSIONS, "permission", input.name());
    PermissionEntity e = new PermissionEntity();
    e.id = UUID.randomUUID();
    e.name = input.name();
    e.createdAt = clock.instant();
    e.updatedAt = e.createdAt;
    repository.saveAndFlush(e);
    access.grantToPermissionManagers(e.id);
    // @feature:audit:start
    audit.write(EndpointId.PERMISSION_CREATE, access.actor(), "CREATE", e.id, null, snapshot(e));
    // @feature:audit:end
    // @feature:redis:start
    cache.invalidate();
    access.rolesChanged();
    // @feature:redis:end
    return dto(e);
  }

  @Transactional
  public PermissionDto.Response update(UUID id, PermissionDto.Update input) {
    PermissionEntity e = entity(id);
    // @feature:audit:start
    Snapshot before = snapshot(e);
    // @feature:audit:end
    if (input.name() != null && !input.name().equals(e.name)) {
      Access.notSystemName(Access.SYSTEM_PERMISSIONS, "permission", e.name);
      Access.notSystemName(Access.SYSTEM_PERMISSIONS, "permission", input.name());
    }
    if (!access.permissions(access.actor()).contains(e.name)) throw ApiException.denied();
    if (input.name() != null) e.name = input.name();
    e.updatedAt = clock.instant();
    repository.flush();
    // @feature:audit:start
    audit.write(EndpointId.PERMISSION_UPDATE, access.actor(), "UPDATE", e.id, before, snapshot(e));
    // @feature:audit:end
    // @feature:redis:start
    cache.invalidate();
    access.rolesChanged();
    // @feature:redis:end
    return dto(e);
  }

  @Transactional
  public void delete(UUID id) {
    PermissionEntity e = entity(id);
    Access.notSystemName(Access.SYSTEM_PERMISSIONS, "permission", e.name);
    if (!access.permissions(access.actor()).contains(e.name)) throw ApiException.denied();
    repository.delete(e);
    repository.flush();
    // @feature:audit:start
    audit.write(EndpointId.PERMISSION_DELETE, access.actor(), "DELETE", e.id, snapshot(e), null);
    // @feature:audit:end
    // @feature:redis:start
    cache.invalidate();
    access.rolesChanged();
    // @feature:redis:end
  }

  public PermissionEntity entity(UUID id) {
    return repository.findById(id).orElseThrow(ApiException::missing);
  }

  // @feature:audit:start
  private Snapshot snapshot(PermissionEntity e) {
    return new Snapshot(e.id, null, e.name, null, null);
  }

  // @feature:audit:end

  private PermissionDto.Response dto(PermissionEntity e) {
    return new PermissionDto.Response(e.id, e.name, e.createdAt, e.updatedAt);
  }
}
