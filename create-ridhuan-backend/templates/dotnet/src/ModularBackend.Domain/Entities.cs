namespace ModularBackend.Domain;

public abstract class Entity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public uint Version { get; set; }
}

// @feature:auth:start
public sealed class User : Entity
{
    public required string Email { get; set; }
    public required string PasswordHash { get; set; }

    // @feature:rbac:start
    public Guid RoleId { get; set; }
    public Role Role { get; set; } = null!;

    // @feature:rbac:end
    public DateTimeOffset? DeletedAt { get; set; }
}

public sealed class RefreshToken
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string TokenHash { get; set; }
    public Guid FamilyId { get; set; }
    public Guid UserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset FamilyExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
    public string? ReplacedByTokenHash { get; set; }
}

public sealed class RefreshFamily
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
}

// @feature:auth:end

// @feature:notifications:start
public sealed class NotificationCounter
{
    public Guid RecipientId { get; set; }
    public long Sequence { get; set; }
}

// @feature:notifications:end

// @feature:email-worker:start
public sealed class EmailJob
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid NotificationId { get; set; }
    public required string Recipient { get; set; }
    public required string Title { get; set; }
    public required string Body { get; set; }
    public string Status { get; set; } = "PENDING";
    public int Attempts { get; set; }
    public DateTimeOffset AvailableAt { get; set; }
    public Guid? LeaseId { get; set; }
    public DateTimeOffset? LeaseUntil { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

// @feature:email-worker:end

// @feature:rbac:start
public sealed class Role : Entity
{
    public required string Name { get; set; }
    public List<RolePermission> Permissions { get; set; } = [];
}

public sealed class Permission : Entity
{
    public required string Name { get; set; }
}

public sealed class RolePermission
{
    public Guid RoleId { get; set; }
    public Guid PermissionId { get; set; }
    public Role Role { get; set; } = null!;
    public Permission Permission { get; set; } = null!;
}

// @feature:rbac:end

// @feature:audit:start
public sealed class ActivityLog
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid? UserId { get; set; }
    public Guid? ActorIdSnapshot { get; set; }
    public string? ActorEmailSnapshot { get; set; }
    public required string Module { get; set; }
    public required string Behavior { get; set; }
    public Guid? EntityId { get; set; }
    public required string EndpointId { get; set; }
    public required string RequestId { get; set; }
    public string? Before { get; set; }
    public string? After { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

// @feature:audit:end

// @feature:uploads:start
public sealed class StoredFile
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Storage { get; set; }
    public required string ObjectKey { get; set; }
    public required string OriginalName { get; set; }
    public required string MimeType { get; set; }
    public long Size { get; set; }
    public Guid? UploaderId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

// @feature:uploads:end

// @feature:notifications:start
public sealed class Notification
{
    public long Sequence { get; set; }
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RecipientId { get; set; }
    public Guid? ActorId { get; set; }
    public required string Title { get; set; }
    public required string Body { get; set; }
    public string EmailStatus { get; set; } = "NOT_REQUESTED";
    public DateTimeOffset? ReadAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
// @feature:notifications:end
