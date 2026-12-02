package com.example.backend.operations;

import com.example.backend.auth.Passwords;
import com.example.backend.config.Settings;
// @feature:rbac:start
import com.example.backend.permissions.*;
import com.example.backend.platform.jobs.Db;
import com.example.backend.roles.*;
// @feature:rbac:end
import com.example.backend.users.*;
import java.time.Clock;
import java.util.*;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SeedService {
  // @feature:rbac:start
  private final RoleRepository roles;
  private final PermissionRepository permissions;
  // @feature:rbac:end
  private final UserRepository users;
  // @feature:rbac:start
  private final Db db;
  // @feature:rbac:end
  private final Settings settings;
  private final Clock clock;
  private final PasswordEncoder encoder;

  public SeedService(
      // @feature:rbac:start
      RoleRepository roles,
      PermissionRepository permissions,
      // @feature:rbac:end
      UserRepository users,
      // @feature:rbac:start
      Db db,
      // @feature:rbac:end
      Settings settings,
      Clock clock,
      PasswordEncoder encoder) {
    // @feature:rbac:start
    this.roles = roles;
    this.permissions = permissions;
    // @feature:rbac:end
    this.users = users;
    // @feature:rbac:start
    this.db = db;
    // @feature:rbac:end
    this.settings = settings;
    this.clock = clock;
    this.encoder = encoder;
  }

  @Transactional
  public void seed() {
    // @feature:rbac:start
    var admin = role("ADMIN");
    role("USER");
    List<String> permissionNames =
        new ArrayList<>(List.of("manage_users", "manage_roles", "manage_permissions"));
    // @feature:uploads:start
    permissionNames.add("manage_uploads");
    // @feature:uploads:end
    // @feature:notifications:start
    permissionNames.add("manage_notifications");
    // @feature:notifications:end
    for (String name : permissionNames) {
      var permission =
          permissions
              .findByName(name)
              .orElseGet(
                  () -> {
                    var e = new PermissionEntity();
                    e.id = UUID.randomUUID();
                    e.name = name;
                    e.createdAt = clock.instant();
                    e.updatedAt = e.createdAt;
                    return permissions.saveAndFlush(e);
                  });
      if (db.count(
              "SELECT COUNT(*) FROM role_permissions WHERE role_id=? AND permission_id=?",
              admin.id,
              permission.id)
          == 0)
        db.update(
            "INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)",
            admin.id,
            permission.id);
    }
    // @feature:rbac:end
    String email = Passwords.email(settings.text("ADMIN_EMAIL", "admin@example.com"));
    if (users.findByEmail(email).isEmpty()) {
      String password = settings.text("ADMIN_PASSWORD", "");
      Passwords.validate(password);
      var e = new UserEntity();
      e.id = UUID.randomUUID();
      e.email = email;
      e.password = encoder.encode(password);
      // @feature:rbac:start
      e.roleId = admin.id;
      // @feature:rbac:end
      e.createdAt = clock.instant();
      e.updatedAt = e.createdAt;
      users.saveAndFlush(e);
    }
  }

  // @feature:rbac:start
  private RoleEntity role(String name) {
    return roles
        .findByName(name)
        .orElseGet(
            () -> {
              var e = new RoleEntity();
              e.id = UUID.randomUUID();
              e.name = name;
              e.createdAt = clock.instant();
              e.updatedAt = e.createdAt;
              return roles.saveAndFlush(e);
            });
  }
  // @feature:rbac:end
}
