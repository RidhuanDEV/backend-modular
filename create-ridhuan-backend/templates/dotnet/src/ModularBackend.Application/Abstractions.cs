// @feature:auth || audit || uploads || notifications:start
using ModularBackend.Domain;

// @feature:auth || audit || uploads || notifications:end

namespace ModularBackend.Application;

public interface IBackendStore
{
    // @feature:auth:start
    Task<User?> UserAsync(Guid id, CancellationToken ct);
    Task<User?> UserByEmailAsync(string email, CancellationToken ct);

    // @feature:auth:end
    // @feature:rbac:start
    Task<Role?> RoleAsync(Guid id, CancellationToken ct);
    Task<Role?> RoleByNameAsync(string name, CancellationToken ct);
    Task<Permission?> PermissionAsync(Guid id, CancellationToken ct);
    Task<IReadOnlyList<Role>> RolesAsync(CancellationToken ct);
    Task<IReadOnlyList<Permission>> PermissionsAsync(CancellationToken ct);

    // @feature:rbac:end
    // @feature:auth:start
    Task<(IReadOnlyList<User> Rows, int Total)> UsersAsync(UserQuery query, CancellationToken ct);

    // @feature:auth:end
    // @feature:rbac:start
    Task<bool> HasPermissionAsync(Guid userId, string permission, CancellationToken ct);
    Task<bool> HasRoleUsersAsync(Guid roleId, CancellationToken ct);

    // @feature:rbac:end
    // @feature:uploads:start
    Task<StoredFile?> FileAsync(Guid id, CancellationToken ct);
    Task<bool> IsFileReferencedAsync(string objectKey, CancellationToken ct);

    // @feature:uploads:end
    // @feature:auth:start
    Task<RefreshToken?> RefreshTokenAsync(string tokenHash, CancellationToken ct);
    Task<RefreshToken?> LockRefreshTokenAsync(Guid id, CancellationToken ct);
    Task<RefreshFamily?> LockRefreshFamilyAsync(Guid id, CancellationToken ct);
    void AddRefreshFamily(RefreshFamily family);
    Task BeginSessionAsync(CancellationToken ct);
    Task RevokeRefreshFamilyAsync(Guid familyId, DateTimeOffset revokedAt, CancellationToken ct);
    Task RevokeUserSessionsAsync(Guid userId, DateTimeOffset revokedAt, CancellationToken ct);

    // @feature:auth:end
    // @feature:rbac:start
    Task LockPermissionsByNameAsync(IReadOnlyList<string> names, CancellationToken ct);
    Task<IReadOnlyList<string>> UnheldPermissionNamesAsync(
        IReadOnlyList<string> names,
        CancellationToken ct
    );
    Task<IReadOnlyList<Role>> RolesWithPermissionAsync(string name, CancellationToken ct);

    // @feature:rbac:end
    // @feature:auth:start
    Task DeleteExpiredRefreshTokensAsync(Guid userId, DateTimeOffset now, CancellationToken ct);
    void AddUser(User user);

    // @feature:auth:end
    // @feature:rbac:start
    void AddRole(Role role);
    void AddPermission(Permission permission);
    void RemoveRole(Role role);
    void RemovePermission(Permission permission);

    // @feature:rbac:end
    // @feature:uploads:start
    void AddFile(StoredFile file);

    // @feature:uploads:end
    // @feature:audit:start
    void AddAudit(ActivityLog log);

    // @feature:audit:end
    // @feature:auth:start
    void AddRefreshToken(RefreshToken token);

    // @feature:auth:end
    Task BeginAsync(CancellationToken ct);
    Task CommitAsync(CancellationToken ct, bool invalidateCache = false);
    Task RollbackAsync(CancellationToken ct);
    Task SaveAsync(CancellationToken ct);
}

// @feature:auth:start
public interface IPasswordService
{
    string Hash(User user, string password);
    bool Verify(User user, string password);
}

public interface ITokenService
{
    string Issue(User user);
}

// @feature:auth:end

public interface IAuditFailureReporter
{
    void Report(Exception exception, string endpointId);
}

// @feature:uploads:start
public sealed record StoredObject(string Storage, string Key);

public interface IObjectStorage
{
    Task<StoredObject> PutAsync(Stream stream, string mime, CancellationToken ct);
    Task RemoveAsync(StoredObject storedObject, CancellationToken ct);
}

// @feature:uploads:end

// @feature:redis:start
public interface ICacheInvalidation
{
    Task InvalidateAsync(CancellationToken ct);
}

// @feature:redis:end

// @feature:notifications:start
public interface INotificationStore
{
    Task<long?> CursorAsync(Guid recipientId, Guid? cursor, CancellationToken ct);
    Task<IReadOnlyList<Notification>> PageAsync(
        Guid recipientId,
        long? before,
        CancellationToken ct
    );
    Task<IReadOnlyList<Notification>?> StreamBatchAsync(
        Guid recipientId,
        long? after,
        CancellationToken ct,
        bool unreadOnly = false
    );
    Task<Notification> CreateAsync(
        Guid recipientId,
        string title,
        string body,
        bool sendEmail,
        OperationContext context,
        CancellationToken ct
    );
    Task<IReadOnlyList<Notification>> ListAsync(
        Guid recipientId,
        bool unreadOnly,
        CancellationToken ct
    );
    Task<Notification> MarkReadAsync(Guid id, OperationContext context, CancellationToken ct);
    Task<Notification> SetEmailStatusAsync(Guid id, string status, CancellationToken ct);
    Task<string?> RecipientEmailAsync(Guid id, CancellationToken ct);
}

// @feature:notifications:end

// @feature:email-worker:start
public interface INotificationMailSender
{
    bool Enabled { get; }
    Task SendAsync(string recipient, string subject, string body, CancellationToken ct);
}
// @feature:email-worker:end
