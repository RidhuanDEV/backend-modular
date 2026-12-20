using System.Text.Json.Serialization;

namespace ModularBackend.Application;

public sealed record Success<T>(T Data, Pagination? Meta = null)
{
    [JsonPropertyName("success")]
    public bool IsSuccess => true;
}

public sealed record Failure(string Message, IReadOnlyList<string> Errors)
{
    [JsonPropertyName("success")]
    public bool IsSuccess => false;
}

public sealed record Pagination(
    int Page,
    int Limit,
    int TotalItems,
    int TotalPages,
    bool HasNextPage,
    bool HasPrevPage
);

public sealed record StatusResult(string Status);

// @feature:auth:start
// RefreshToken is null (omitted) when the refresh token travels in an httpOnly cookie.
public sealed record AuthTokensResult(
    string AccessToken,
    string? RefreshToken,
    string TokenType,
    int ExpiresIn
)
{
    // Shared field name across the template family. AccessToken stays for existing clients.
    public string Token => AccessToken;
}

public sealed record RefreshRequest(string RefreshToken);

// @feature:auth:end

// @feature:rbac:start
public sealed record PermissionSummary(Guid Id, string Name);

public sealed record PermissionResult(
    Guid Id,
    string Name,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt
);

public sealed record RoleGrant(PermissionSummary Permission);

public sealed record RoleResult(
    Guid Id,
    string Name,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<RoleGrant>? Permissions = null
);

public sealed record UserRole(Guid Id, string Name, IReadOnlyList<PermissionSummary> Permissions);

// @feature:rbac:end

// @feature:auth:start
public sealed record UserResult(
    Guid Id,
    string Email,
    // @feature:rbac:start
    Guid RoleId,
    // @feature:rbac:end
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt
    // @feature:rbac:start
    ,
    UserRole? Role = null
// @feature:rbac:end
);

public sealed record UserProjection(
    Guid? Id = null,
    string? Email = null,
    // @feature:rbac:start
    Guid? RoleId = null,
    // @feature:rbac:end
    DateTimeOffset? CreatedAt = null,
    DateTimeOffset? UpdatedAt = null
    // @feature:rbac:start
    ,
    UserRole? Role = null
// @feature:rbac:end
);

public sealed record AuthUserResult(
    Guid Id,
    string Email,
    // @feature:rbac:start
    Guid RoleId,
    // @feature:rbac:end
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt
);

// What every authenticated request needs to know about its caller.
public sealed record ActiveUser(
    // @feature:rbac:start
    Guid RoleId,
    // @feature:rbac:end
    string Email
);

// @feature:rbac:start
public sealed record RoleGrants(IReadOnlyList<string> Permissions);

// @feature:rbac:end

// Permissions are live grants for showing or hiding UI. Every endpoint still checks access.
public sealed record CurrentUserResult(
    Guid Id,
    string Email,
    // @feature:rbac:start
    Guid RoleId,
    IReadOnlyList<string> Permissions,
    // @feature:rbac:end
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt
);

// @feature:auth:end

// @feature:uploads:start
public sealed record FileResult(
    Guid Id,
    string OriginalName,
    string MimeType,
    long Size,
    DateTimeOffset CreatedAt
);

// @feature:uploads:end

// @feature:notifications:start
// ReadAt stays in the body as null for unread items, matching the stream and the OpenAPI schema.
public sealed record NotificationResult(
    Guid Id,
    Guid RecipientId,
    string Title,
    string Body,
    string EmailStatus,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] DateTimeOffset? ReadAt,
    DateTimeOffset CreatedAt
);

// @feature:notifications:end

// @feature:auth:start
public sealed record UserQuery(
    int Page = 1,
    int Limit = 10,
    string? SortBy = null,
    string? OrderBy = null,
    string? Search = null,
    string? Fields = null
);

public sealed record PageResult(IReadOnlyList<UserProjection> Data, Pagination Meta);

// @feature:auth:end

public sealed record Actor(
    Guid Id,
    string Email
    // @feature:rbac:start
    ,
    Guid RoleId
// @feature:rbac:end
);

public enum AuditMode
{
    Required,
    Optional,
    None,
}

public enum CacheMode
{
    Read,
    Off,
}

public enum RateLimitGroup
{
    Auth,
    Public,
    Internal,
}

public sealed record OperationContext(
    string EndpointId,
    string Module,
    AuditMode Audit,
    Actor? Actor,
    string RequestId
);

public sealed class ApiException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}
