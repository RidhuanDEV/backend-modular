package com.example.backend.permissions;

import com.example.backend.platform.http.Present;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import tools.jackson.databind.annotation.JsonDeserialize;

public final class PermissionDto {
  private PermissionDto() {}

  public record Create(@NotBlank @Size(max = 128) String name) {}

  public record Update(
      @JsonDeserialize(using = Present.class)
          @Nullable
          @Pattern(regexp = ".*\\S.*")
          @Size(max = 128)
          String name) {}

  public record Brief(UUID id, String name) {}

  public record Response(UUID id, String name, Instant createdAt, Instant updatedAt) {}
}
