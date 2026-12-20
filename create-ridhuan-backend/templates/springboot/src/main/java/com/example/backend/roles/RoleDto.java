package com.example.backend.roles;

import com.example.backend.permissions.PermissionDto;
import com.example.backend.platform.http.Present;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hibernate.validator.constraints.UniqueElements;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.annotation.JsonDeserialize;

public final class RoleDto {
  private RoleDto() {}

  public record Create(@NotBlank @Size(max = 64) String name) {}

  public record Update(
      @JsonDeserialize(using = Present.class) @Nullable @Pattern(regexp = ".*\\S.*") @Size(max = 64)
          String name) {}

  public record Assign(@NotEmpty @UniqueElements List<@NotNull UUID> permissionIds) {}

  public record Link(PermissionDto.Brief permission) {}

  public record Response(
      UUID id, String name, Instant createdAt, Instant updatedAt, List<Link> permissions) {}

  public record Base(UUID id, String name, Instant createdAt, Instant updatedAt) {}
}
