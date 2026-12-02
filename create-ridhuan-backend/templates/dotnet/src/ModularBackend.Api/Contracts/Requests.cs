using System.ComponentModel.DataAnnotations;
// @feature:auth:start
using System.Text.Json.Serialization;

// @feature:auth:end

namespace ModularBackend.Api.Contracts;

// @feature:auth:start
public sealed record RegisterRequest(
    [Required, EmailAddress] string Email,
    [Required, MinLength(6), MaxLength(128)] string Password
);

public sealed record LoginRequest(
    [Required, EmailAddress] string Email,
    [Required, MinLength(1), MaxLength(128)] string Password
);

// Optional so cookie mode can read the httpOnly cookie instead; the controller enforces presence.
public sealed record RefreshTokenRequest([MinLength(32), MaxLength(128)] string? RefreshToken);

public sealed record CreateUserRequest(
    [Required, EmailAddress] string Email,
    [Required, MinLength(6), MaxLength(128)] string Password
    // @feature:rbac:start
    ,
    [Required, NonEmptyGuid] Guid RoleId
// @feature:rbac:end
);

public sealed record UpdateUserRequest(
    [property: JsonConverter(typeof(NonNullStringConverter))] [EmailAddress] string? Email = null
    // @feature:rbac:start
    ,
    [property: JsonConverter(typeof(NonNullGuidConverter))] [NonEmptyGuid] Guid? RoleId = null
// @feature:rbac:end
);

// @feature:auth:end

// @feature:rbac:start
public sealed record CreateRoleRequest([Required, StringLength(64, MinimumLength = 1)] string Name);

public sealed record UpdateRoleRequest(
    [property: JsonConverter(typeof(NonNullStringConverter))]
    [StringLength(64, MinimumLength = 1)]
        string? Name = null
);

public sealed record CreatePermissionRequest(
    [Required, StringLength(128, MinimumLength = 1)] string Name
);

public sealed record UpdatePermissionRequest(
    [property: JsonConverter(typeof(NonNullStringConverter))]
    [StringLength(128, MinimumLength = 1)]
        string? Name = null
);

public sealed record AssignPermissionsRequest([Required, MinLength(1)] Guid[] PermissionIds);

// @feature:rbac:end

// @feature:notifications:start
public sealed record CreateNotificationRequest(
    [Required, NonEmptyGuid] Guid RecipientId,
    [Required, StringLength(160, MinimumLength = 1)] string Title,
    [Required, StringLength(4000, MinimumLength = 1)] string Body,
    bool SendEmail = false
);

// @feature:notifications:end

public sealed class NonEmptyGuidAttribute : ValidationAttribute
{
    public override bool IsValid(object? value) =>
        value is null || value is Guid id && id != Guid.Empty;
}
