package com.example.backend.users;

// @feature:rbac:start
import com.example.backend.permissions.PermissionDto;
// @feature:rbac:end
import com.example.backend.platform.http.Present;
import jakarta.validation.constraints.*;
import java.time.Instant;
// @feature:rbac:start
import java.util.List;
// @feature:rbac:end
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.annotation.JsonDeserialize;

public final class UserDto {
  private UserDto() {}

  public record Create(
      @NotBlank @Email @Size(max = 255) String email, // user email
      // @feature:rbac:start
      @NotNull UUID roleId, // assigned role
      // @feature:rbac:end
      @NotBlank @Size(min = 6) String password) {}

  public record Update(
      // @feature:rbac:start
      @JsonDeserialize(using = Present.class) @Nullable UUID roleId, // optional role change
      // @feature:rbac:end
      @JsonDeserialize(using = Present.class) @Nullable @Email @Size(max = 255) String email) {}

  public record Safe(
      UUID id, // user id
      String email, // user email
      // @feature:rbac:start
      UUID roleId, // assigned role
      // @feature:rbac:end
      Instant createdAt,
      Instant updatedAt) {}

  /** Permissions are live grants for showing or hiding UI. Every endpoint still checks access. */
  public record Current(
      UUID id, // user id
      String email, // user email
      // @feature:rbac:start
      UUID roleId, // assigned role
      List<String> permissions, // granted permission names
      // @feature:rbac:end
      Instant createdAt,
      Instant updatedAt) {}

  // @feature:rbac:start
  public record Role(UUID id, String name, List<PermissionDto.Brief> permissions) {}

  // @feature:rbac:end

  public record Response(
      UUID id, // user id
      String email, // user email
      // @feature:rbac:start
      UUID roleId, // assigned role
      Role role, // expanded role
      // @feature:rbac:end
      Instant createdAt,
      Instant updatedAt) {}

  @com.fasterxml.jackson.annotation.JsonInclude(
      com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Projection(
      @Nullable UUID id, // user id
      @Nullable String email, // user email
      // @feature:rbac:start
      @Nullable UUID roleId, // assigned role
      @Nullable Role role, // expanded role
      // @feature:rbac:end
      @Nullable Instant createdAt,
      @Nullable Instant updatedAt) {}

  public record Query(
      @Min(1) int page,
      @Min(1) @Max(100) int limit,
      String sortBy,
      String orderBy,
      String search,
      String fields) {}
}
