using System.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using ModularBackend.Application;
// @feature:auth || audit || uploads:start
using ModularBackend.Domain;
// @feature:auth || audit || uploads:end
using MySql.Data.MySqlClient;
// @feature:auth:start
using MySql.EntityFrameworkCore.Extensions;
// @feature:auth:end
using Npgsql;

namespace ModularBackend.Infrastructure.Persistence;

public sealed class BackendStore(BackendDbContext db) : IBackendStore
{
    private IDbContextTransaction? transaction;

    // @feature:auth:start
    private IQueryable<User> Users =>
        db
            .Users
            // @feature:rbac:start
            .Include(x => x.Role)
                .ThenInclude(x => x.Permissions)
                    .ThenInclude(x => x.Permission)
    // @feature:rbac:end
    ;

    // @feature:auth:end
    // @feature:rbac:start
    private IQueryable<Role> Roles =>
        db.Roles.Include(x => x.Permissions).ThenInclude(x => x.Permission);

    // @feature:rbac:end

    // @feature:auth:start
    public Task<User?> UserAsync(Guid id, CancellationToken ct) =>
        Users.SingleOrDefaultAsync(x => x.Id == id, ct);

    public Task<User?> UserByEmailAsync(string email, CancellationToken ct) =>
        Users.IgnoreQueryFilters().SingleOrDefaultAsync(x => x.Email == email, ct);

    // @feature:auth:end

    // @feature:rbac:start
    public Task<Role?> RoleAsync(Guid id, CancellationToken ct) =>
        Roles.SingleOrDefaultAsync(x => x.Id == id, ct);

    public Task<Role?> RoleByNameAsync(string name, CancellationToken ct) =>
        Roles.SingleOrDefaultAsync(x => x.Name == name, ct);

    public Task<Permission?> PermissionAsync(Guid id, CancellationToken ct) =>
        db.Permissions.SingleOrDefaultAsync(x => x.Id == id, ct);

    public async Task<IReadOnlyList<Role>> RolesAsync(CancellationToken ct) =>
        await Roles.OrderBy(x => x.Name).ToArrayAsync(ct);

    public async Task<IReadOnlyList<Permission>> PermissionsAsync(CancellationToken ct) =>
        await db.Permissions.OrderBy(x => x.Name).ToArrayAsync(ct);

    // @feature:rbac:end

    // @feature:auth:start
    public async Task<(IReadOnlyList<User> Rows, int Total)> UsersAsync(
        UserQuery query,
        CancellationToken ct
    )
    {
        var users = Users;
        if (!string.IsNullOrEmpty(query.Search))
            users = users.Where(x => x.Email.ToLower().Contains(query.Search.ToLower()));
        var total = await users.CountAsync(ct);
        var desc = query.OrderBy == "desc";
        users = query.SortBy switch
        {
            "email" => desc ? users.OrderByDescending(x => x.Email) : users.OrderBy(x => x.Email),
            "updatedAt" => desc
                ? users.OrderByDescending(x => x.UpdatedAt)
                : users.OrderBy(x => x.UpdatedAt),
            _ => desc ? users.OrderByDescending(x => x.CreatedAt) : users.OrderBy(x => x.CreatedAt),
        };
        return (
            await users
                .Skip(checked((query.Page - 1) * query.Limit))
                .Take(query.Limit)
                .ToArrayAsync(ct),
            total
        );
    }

    // @feature:auth:end

    // @feature:rbac:start
    public Task<bool> HasPermissionAsync(Guid userId, string permission, CancellationToken ct) =>
        db.Users.AnyAsync(
            u => u.Id == userId && u.Role.Permissions.Any(g => g.Permission.Name == permission),
            ct
        );

    public Task<bool> HasRoleUsersAsync(Guid roleId, CancellationToken ct) =>
        db.Users.IgnoreQueryFilters().AnyAsync(x => x.RoleId == roleId, ct);

    // @feature:rbac:end

    // @feature:uploads:start
    public Task<StoredFile?> FileAsync(Guid id, CancellationToken ct) =>
        db.StoredFiles.SingleOrDefaultAsync(x => x.Id == id, ct);

    public Task<bool> IsFileReferencedAsync(string objectKey, CancellationToken ct) =>
        db.StoredFiles.AnyAsync(f => f.ObjectKey == objectKey, ct);

    // @feature:uploads:end

    // @feature:auth:start
    public Task<RefreshToken?> RefreshTokenAsync(string tokenHash, CancellationToken ct) =>
        db.RefreshTokens.AsNoTracking().SingleOrDefaultAsync(x => x.TokenHash == tokenHash, ct);

    public async Task<RefreshFamily?> LockRefreshFamilyAsync(Guid id, CancellationToken ct) =>
        (
            await (
                db.Database.IsMySql()
                    ? db.RefreshFamilies.FromSqlInterpolated(
                        $"SELECT * FROM refresh_families WHERE Id={id.ToString("D")} FOR UPDATE"
                    )
                    : db.RefreshFamilies.FromSqlInterpolated(
                        $"SELECT * FROM refresh_families WHERE \"Id\"={id} FOR UPDATE"
                    )
            ).ToListAsync(ct)
        ).SingleOrDefault();

    public async Task<RefreshToken?> LockRefreshTokenAsync(Guid id, CancellationToken ct) =>
        (
            await (
                db.Database.IsMySql()
                    ? db.RefreshTokens.FromSqlInterpolated(
                        $"SELECT * FROM refresh_tokens WHERE Id={id.ToString("D")} FOR UPDATE"
                    )
                    : db.RefreshTokens.FromSqlInterpolated(
                        $"SELECT * FROM refresh_tokens WHERE \"Id\"={id} FOR UPDATE"
                    )
            ).ToListAsync(ct)
        ).SingleOrDefault();

    public void AddRefreshFamily(RefreshFamily family) => db.RefreshFamilies.Add(family);

    public async Task BeginSessionAsync(CancellationToken ct) =>
        transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);

    public async Task RevokeRefreshFamilyAsync(
        Guid familyId,
        DateTimeOffset revokedAt,
        CancellationToken ct
    ) =>
        _ = await db
            .RefreshTokens.Where(x => x.FamilyId == familyId && x.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, revokedAt), ct);

    public async Task RevokeUserSessionsAsync(
        Guid userId,
        DateTimeOffset revokedAt,
        CancellationToken ct
    )
    {
        _ = await db
            .RefreshFamilies.Where(x => x.UserId == userId && x.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, revokedAt), ct);
        _ = await db
            .RefreshTokens.Where(x => x.UserId == userId && x.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, revokedAt), ct);
    }

    // @feature:auth:end

    // @feature:rbac:start
    // Locking read sees committed rows under PostgreSQL and MySQL REPEATABLE READ.
    // Fixed order keeps concurrent RBAC mutations from deadlocking on these row locks.
    public async Task LockPermissionsByNameAsync(IReadOnlyList<string> names, CancellationToken ct)
    {
        foreach (var name in names.Order(StringComparer.Ordinal))
            _ = db.Database.IsMySql()
                ? await db.Database.ExecuteSqlInterpolatedAsync(
                    $"SELECT Id FROM permissions WHERE Name = {name} FOR UPDATE",
                    ct
                )
                : await db.Database.ExecuteSqlInterpolatedAsync(
                    $"SELECT \"Id\" FROM permissions WHERE \"Name\" = {name} FOR UPDATE",
                    ct
                );
    }

    public async Task<IReadOnlyList<string>> UnheldPermissionNamesAsync(
        IReadOnlyList<string> names,
        CancellationToken ct
    ) =>
        await db
            .Permissions.Where(p =>
                names.Contains(p.Name)
                && !db.RolePermissions.Any(rp =>
                    rp.PermissionId == p.Id
                    && db.Users.IgnoreQueryFilters()
                        .Any(u => u.RoleId == rp.RoleId && u.DeletedAt == null)
                )
            )
            .Select(p => p.Name)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<Role>> RolesWithPermissionAsync(
        string name,
        CancellationToken ct
    ) =>
        await db
            .Roles.Include(r => r.Permissions)
            .Where(r => r.Permissions.Any(rp => rp.Permission.Name == name))
            .ToListAsync(ct);

    // @feature:rbac:end

    // @feature:auth:start
    public async Task DeleteExpiredRefreshTokensAsync(
        Guid userId,
        DateTimeOffset now,
        CancellationToken ct
    ) =>
        _ = await db
            .RefreshTokens.Where(x => x.UserId == userId && x.ExpiresAt < now)
            .ExecuteDeleteAsync(ct);

    public void AddUser(User user) => db.Users.Add(user);

    // @feature:auth:end

    // @feature:rbac:start
    public void AddRole(Role role) => db.Roles.Add(role);

    public void AddPermission(Permission permission) => db.Permissions.Add(permission);

    public void RemoveRole(Role role) => db.Roles.Remove(role);

    public void RemovePermission(Permission permission) => db.Permissions.Remove(permission);

    // @feature:rbac:end

    // @feature:uploads:start
    public void AddFile(StoredFile file) => db.StoredFiles.Add(file);

    // @feature:uploads:end

    // @feature:audit:start
    public void AddAudit(ActivityLog log) => db.ActivityLogs.Add(log);

    // @feature:audit:end

    // @feature:auth:start
    public void AddRefreshToken(RefreshToken token) => db.RefreshTokens.Add(token);

    // @feature:auth:end

    public async Task BeginAsync(CancellationToken ct) =>
        transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);

    public async Task CommitAsync(CancellationToken ct, bool invalidateCache = false)
    {
        await SaveAsync(ct);
        if (transaction is null)
            throw new InvalidOperationException("No transaction");
        // @feature:redis:start
        if (invalidateCache)
            await db
                .CacheGenerations.Where(x => x.Id == 1)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Version, x => x.Version + 1), ct);
        // @feature:redis:end
        try
        {
            await transaction.CommitAsync(ct);
        }
        catch (PostgresException ex) when (ex.SqlState == "40001")
        {
            throw new ApiException(409, "Concurrent change; retry request");
        }
        catch (MySqlException ex) when (ex.Number is 1205 or 1213)
        {
            throw new ApiException(409, "Concurrent change; retry request");
        }
        await transaction.DisposeAsync();
        transaction = null;
    }

    public async Task RollbackAsync(CancellationToken ct)
    {
        if (transaction is not null)
        {
            await transaction.RollbackAsync(ct);
            await transaction.DisposeAsync();
            transaction = null;
        }
        db.ChangeTracker.Clear();
    }

    public async Task SaveAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new ApiException(409, "Concurrent change; retry request");
        }
        catch (DbUpdateException ex)
            when (ex.InnerException is PostgresException { SqlState: "23505" })
        {
            throw new ApiException(409, "Resource already exists");
        }
        catch (DbUpdateException ex)
            when (ex.InnerException is PostgresException { SqlState: "23503" })
        {
            throw new ApiException(409, "Resource is referenced or missing");
        }
        catch (DbUpdateException ex)
            when (ex.InnerException is PostgresException { SqlState: "40001" })
        {
            throw new ApiException(409, "Concurrent change; retry request");
        }
        catch (DbUpdateException ex) when (ex.InnerException is MySqlException { Number: 1062 })
        {
            throw new ApiException(409, "Resource already exists");
        }
        catch (DbUpdateException ex)
            when (ex.InnerException is MySqlException { Number: 1451 or 1452 })
        {
            throw new ApiException(409, "Resource is referenced or missing");
        }
        catch (DbUpdateException ex)
            when (ex.InnerException is MySqlException { Number: 1205 or 1213 })
        {
            throw new ApiException(409, "Concurrent change; retry request");
        }
    }
}
