// @feature:auth:start
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
// @feature:auth:end
// @feature:auth || audit:start
using ModularBackend.Domain;

// @feature:auth || audit:end

namespace ModularBackend.Application;

public sealed class BackendService(
    // @feature:auth || audit:start
    IBackendStore store,
    TimeProvider clock
    // @feature:auth || audit:end
    // @feature:auth:start
    ,
    IPasswordService passwords,
    ITokenService tokens,
    RefreshSessionPolicy sessions
    // @feature:auth:end
    // @feature:audit:start
    ,
    IAuditFailureReporter auditFailures
// @feature:audit:end
)
{
    // @feature:auth:start
    private static readonly HashSet<string> SelectableUserFields = new(StringComparer.Ordinal)
    {
        "id",
        "email",
        // @feature:rbac:start
        "roleId",
        // @feature:rbac:end
    };

    private static UserResult Map(User u) =>
        new(
            u.Id,
            u.Email,
            // @feature:rbac:start
            u.RoleId,
            // @feature:rbac:end
            u.CreatedAt,
            u.UpdatedAt
            // @feature:rbac:start
            ,
            new UserRole(
                u.Role.Id,
                u.Role.Name,
                u.Role.Permissions.Select(p => new PermissionSummary(
                        p.Permission.Id,
                        p.Permission.Name
                    ))
                    .ToArray()
            )
        // @feature:rbac:end
        );

    private static AuthUserResult AuthMap(User u) =>
        new(
            u.Id,
            u.Email,
            // @feature:rbac:start
            u.RoleId,
            // @feature:rbac:end
            u.CreatedAt,
            u.UpdatedAt
        );

    // Emails are case-insensitive identities; MySQL uses a binary collation, so normalize here.
    private static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();

    // @feature:auth:end

    // @feature:rbac:start
    private static RoleResult Map(Role r, bool grants = true) =>
        new(
            r.Id,
            r.Name,
            r.CreatedAt,
            r.UpdatedAt,
            grants
                ? r
                    .Permissions.Select(p => new RoleGrant(new(p.Permission.Id, p.Permission.Name)))
                    .ToArray()
                : null
        );

    private static PermissionResult Map(Permission p) =>
        new(p.Id, p.Name, p.CreatedAt, p.UpdatedAt);

    // @feature:rbac:end

    // @feature:uploads:start
    public static FileResult MapFile(StoredFile f) =>
        new(f.Id, f.OriginalName, f.MimeType, f.Size, f.CreatedAt);

    // @feature:uploads:end

    // @feature:audit:start
    private ActivityLog Audit(
        OperationContext ctx,
        string behavior,
        Guid? id,
        string? before,
        string? after
    ) =>
        new()
        {
            UserId = ctx.Actor?.Id,
            ActorIdSnapshot = ctx.Actor?.Id,
            ActorEmailSnapshot = ctx.Actor?.Email,
            Module = ctx.Module,
            EndpointId = ctx.EndpointId,
            RequestId = ctx.RequestId,
            Behavior = behavior,
            EntityId = id,
            Before = AuditRedactor.Redact(before),
            After = AuditRedactor.Redact(after),
            CreatedAt = clock.GetUtcNow(),
        };

    // @feature:audit:end

    // @feature:auth:start
    private async Task<T> MutateAsync<T>(
        OperationContext ctx,
        string behavior,
        Func<CancellationToken, Task<(T Result, Guid Id, string? Before, string? After)>> mutation,
        CancellationToken ct,
        bool invalidateCache = true
    )
    {
        await store.BeginAsync(ct);
        (T Result, Guid Id, string? Before, string? After) result;
        try
        {
            result = await mutation(ct);
            if (ctx.EndpointId == "auth.register" && result.Result is AuthUserResult registered)
                ctx = ctx with
                {
                    Actor = new(
                        registered.Id,
                        registered.Email
                        // @feature:rbac:start
                        ,
                        registered.RoleId
                    // @feature:rbac:end
                    ),
                };
            // @feature:audit:start
            if (ctx.Audit == AuditMode.Required)
                store.AddAudit(Audit(ctx, behavior, result.Id, result.Before, result.After));
            // @feature:audit:end
            await store.CommitAsync(ct, invalidateCache);
        }
        catch
        {
            await store.RollbackAsync(CancellationToken.None);
            throw;
        }
        // @feature:audit:start
        if (ctx.Audit == AuditMode.Optional)
            await OptionalAuditAsync(Audit(ctx, behavior, result.Id, result.Before, result.After));
        // @feature:audit:end
        return result.Result;
    }

    // @feature:auth:end

    // @feature:audit:start
    private async Task OptionalAuditAsync(ActivityLog audit)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        try
        {
            store.AddAudit(audit);
            await store.SaveAsync(timeout.Token);
        }
        catch (Exception ex)
        {
            auditFailures.Report(ex, audit.EndpointId);
        }
    }

    // @feature:audit:end

    // @feature:auth:start
    public async Task<AuthUserResult> RegisterAsync(
        string email,
        string password,
        OperationContext ctx,
        CancellationToken ct
    )
    {
        return await MutateAsync<AuthUserResult>(
            ctx,
            "REGISTER",
            async token =>
            {
                if (await store.UserByEmailAsync(NormalizeEmail(email), token) is not null)
                    throw new ApiException(409, "Email already registered");
                // @feature:rbac:start
                var role =
                    await store.RoleByNameAsync("user", token)
                    ?? throw new ApiException(
                        500,
                        "Default role not found. Please seed the database."
                    );
                // @feature:rbac:end
                var user = NewUser(
                    email,
                    password
                    // @feature:rbac:start
                    ,
                    role
                // @feature:rbac:end
                );
                store.AddUser(user);
                var result = AuthMap(user);
                return (result, user.Id, null, JsonSerializer.Serialize(result));
            },
            ct,
            invalidateCache: false
        );
    }

    private User NewUser(
        string email,
        string password
        // @feature:rbac:start
        ,
        Role role
    // @feature:rbac:end
    )
    {
        var user = new User
        {
            Email = NormalizeEmail(email),
            PasswordHash = "",
            // @feature:rbac:start
            RoleId = role.Id,
            Role = role,
            // @feature:rbac:end
            CreatedAt = clock.GetUtcNow(),
            UpdatedAt = clock.GetUtcNow(),
        };
        user.PasswordHash = passwords.Hash(user, password);
        return user;
    }

    // Unknown emails still pay one hash verification so response time does not reveal which accounts exist.
    private static string? timingHash;

    private void VerifyAgainstDummyHash(string password)
    {
        var dummy = new User { Email = "", PasswordHash = "" };
        dummy.PasswordHash = timingHash ??= passwords.Hash(
            dummy,
            Convert.ToHexString(RandomNumberGenerator.GetBytes(16))
        );
        passwords.Verify(dummy, password);
    }

    // @feature:auth:end

    // @feature:rbac:start
    // The seeded administrator role. Access is decided by RBAC permissions; only file ownership trusts it by name.
    public const string RootRole = "admin";
    public const string DefaultRole = "user";

    // Code depends on these by name (registration, file ownership, route policies),
    // so they cannot be renamed, deleted or recreated; renaming a permission would mint access.
    public static readonly IReadOnlyList<string> SystemRoles = [RootRole, DefaultRole];
    public static readonly IReadOnlyList<string> SystemPermissions =
    [
        "manage_users",
        "manage_roles",
        "manage_permissions",
        // @feature:uploads:start
        "manage_uploads",
        // @feature:uploads:end
        // @feature:notifications:start
        "manage_notifications",
        // @feature:notifications:end
    ];

    // Names are compared exactly, so " admin " must not slip past the system-name rules.
    private static string NormalizeName(string name)
    {
        var trimmed = name.Trim();
        if (trimmed.Length == 0)
            throw new ApiException(400, "Name must not be blank");
        return trimmed;
    }

    private static void EnsureNotSystemName(IReadOnlyList<string> names, string kind, string? name)
    {
        if (name is not null && names.Contains(name, StringComparer.Ordinal))
            throw new ApiException(
                403,
                $"System {kind} '{name}' cannot be created, renamed or deleted"
            );
    }

    // Lockout guard: every system permission must stay held by at least one active user,
    // or nobody could grant it again. Locks the system permission rows so concurrent RBAC
    // mutations serialize, and returns a check to run after the mutation. Only permissions
    // that become unheld fail.
    private async Task<Func<Task>> GuardSystemPermissionHoldersAsync(CancellationToken ct)
    {
        await store.LockPermissionsByNameAsync(SystemPermissions, ct);
        var before = (await store.UnheldPermissionNamesAsync(SystemPermissions, ct)).ToHashSet(
            StringComparer.Ordinal
        );
        return async () =>
        {
            await store.SaveAsync(ct);
            var lost = (
                await store.UnheldPermissionNamesAsync(SystemPermissions, ct)
            ).FirstOrDefault(name => !before.Contains(name));
            if (lost is not null)
                throw new ApiException(403, $"Change would leave no active user holding '{lost}'");
        };
    }

    private async Task<bool> IsRootAsync(Actor? actor, CancellationToken ct) =>
        actor is not null && (await store.RoleAsync(actor.RoleId, ct))?.Name == RootRole;

    // Anti-escalation rule: an actor may only grant, assign or manage permissions it already holds.
    // Route policies (manage_users, manage_roles) decide who may call an endpoint; this decides what they may hand out.
    private async Task EnsureWithinActorAsync(
        OperationContext ctx,
        IEnumerable<Guid> permissionIds,
        CancellationToken ct
    )
    {
        var required = permissionIds.ToHashSet();
        if (required.Count == 0)
            return;
        var actorRole = ctx.Actor is null ? null : await store.RoleAsync(ctx.Actor.RoleId, ct);
        if (
            actorRole is null
            || !required.IsSubsetOf(actorRole.Permissions.Select(p => p.PermissionId))
        )
            throw new ApiException(403, "You cannot grant or manage permissions you do not hold");
    }

    private Task EnsureRoleWithinActorAsync(
        OperationContext ctx,
        Role role,
        CancellationToken ct
    ) => EnsureWithinActorAsync(ctx, role.Permissions.Select(p => p.PermissionId).ToArray(), ct);

    // @feature:rbac:end

    // @feature:auth:start
    private static string NewRefreshToken() =>
        Convert
            .ToBase64String(RandomNumberGenerator.GetBytes(32))
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

    private static string HashRefreshToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private AuthTokensResult IssuePair(User user, string refreshToken) =>
        new(tokens.Issue(user), refreshToken, "Bearer", 900);

    // Login passes no family expiry and starts the absolute lifetime; rotation reuses the family's.
    private (RefreshToken Entity, string Plaintext) CreateRefreshToken(
        Guid userId,
        Guid? familyId = null,
        DateTimeOffset? familyExpiresAt = null
    )
    {
        var now = clock.GetUtcNow();
        var raw = NewRefreshToken();
        var familyExpiry = familyExpiresAt ?? now.AddDays(sessions.AbsoluteDays);
        var idleExpiry = now.AddDays(sessions.IdleDays);
        return (
            new RefreshToken
            {
                TokenHash = HashRefreshToken(raw),
                FamilyId = familyId ?? Guid.NewGuid(),
                UserId = userId,
                CreatedAt = now,
                ExpiresAt = idleExpiry < familyExpiry ? idleExpiry : familyExpiry,
                FamilyExpiresAt = familyExpiry,
            },
            raw
        );
    }

    public async Task<AuthTokensResult> LoginAsync(
        string email,
        string password,
        OperationContext ctx,
        CancellationToken ct
    )
    {
        var user = await store.UserByEmailAsync(NormalizeEmail(email), ct);
        // Always pay one hash verification, so neither unknown nor deleted accounts answer faster.
        var valid = false;
        if (user is null)
            VerifyAgainstDummyHash(password);
        else
            valid = passwords.Verify(user, password);
        if (user is null || user.DeletedAt is not null || !valid)
            throw new ApiException(401, "Invalid email or password");
        var (refresh, plaintext) = CreateRefreshToken(user.Id);
        await store.BeginAsync(ct);
        try
        {
            store.AddRefreshFamily(
                new RefreshFamily
                {
                    Id = refresh.FamilyId,
                    UserId = user.Id,
                    CreatedAt = refresh.CreatedAt,
                    ExpiresAt = refresh.FamilyExpiresAt,
                }
            );
            store.AddRefreshToken(refresh);
            // @feature:audit:start
            if (ctx.Audit == AuditMode.Required)
                store.AddAudit(
                    Audit(
                        ctx with
                        {
                            Actor = new(
                                user.Id,
                                user.Email
                                // @feature:rbac:start
                                ,
                                user.RoleId
                            // @feature:rbac:end
                            ),
                        },
                        "LOGIN",
                        user.Id,
                        null,
                        JsonSerializer.Serialize(new { user.Id, Name = user.Email })
                    )
                );
            // @feature:audit:end
            await store.CommitAsync(ct, invalidateCache: false);
        }
        catch
        {
            await store.RollbackAsync(CancellationToken.None);
            throw;
        }
        // @feature:audit:start
        if (ctx.Audit == AuditMode.Optional)
            await OptionalAuditAsync(
                Audit(
                    ctx with
                    {
                        Actor = new(
                            user.Id,
                            user.Email
                            // @feature:rbac:start
                            ,
                            user.RoleId
                        // @feature:rbac:end
                        ),
                    },
                    "LOGIN",
                    user.Id,
                    null,
                    null
                )
            );
        // @feature:audit:end
        return IssuePair(user, plaintext);
    }

    public async Task<AuthTokensResult> RefreshAsync(
        string suppliedToken,
        OperationContext ctx,
        CancellationToken ct
    )
    {
        var lookup = await store.RefreshTokenAsync(HashRefreshToken(suppliedToken), ct);
        if (lookup is null)
            throw new ApiException(401, "Invalid refresh token");
        User? user = null;
        string? plaintext = null;
        // @feature:audit:start
        ActivityLog? entry = null;
        // @feature:audit:end
        await store.BeginSessionAsync(ct);
        try
        {
            var family = await store.LockRefreshFamilyAsync(lookup.FamilyId, ct);
            var current = await store.LockRefreshTokenAsync(lookup.Id, ct);
            var now = clock.GetUtcNow();
            if (family is null || current is null)
                throw new ApiException(401, "Invalid refresh token");
            // @feature:audit:start
            var before = JsonSerializer.Serialize(
                new { family.ExpiresAt, Revoked = family.RevokedAt is not null }
            );
            // @feature:audit:end
            user = await store.UserAsync(current.UserId, ct);
            ctx = ctx with
            {
                Actor = user is null
                    ? null
                    : new(
                        user.Id,
                        user.Email
                        // @feature:rbac:start
                        ,
                        user.RoleId
                    // @feature:rbac:end
                    ),
            };
            if (
                family.RevokedAt is not null
                || family.ExpiresAt <= now
                || current.RevokedAt is not null
                || current.ExpiresAt <= now
                || user is null
                || user.DeletedAt is not null
            )
            {
                family.RevokedAt ??= now;
                await store.RevokeRefreshFamilyAsync(family.Id, now, ct);
                // @feature:audit:start
                entry = Audit(
                    ctx,
                    "REFRESH_REPLAY",
                    family.Id,
                    before,
                    JsonSerializer.Serialize(new { family.ExpiresAt, Revoked = true })
                );
                // @feature:audit:end
                user = null;
            }
            else
            {
                var (replacement, raw) = CreateRefreshToken(user.Id, family.Id, family.ExpiresAt);
                plaintext = raw;
                current.RevokedAt = now;
                current.ReplacedByTokenHash = replacement.TokenHash;
                store.AddRefreshToken(replacement);
                // @feature:audit:start
                entry = Audit(
                    ctx,
                    "TOKEN_REFRESH",
                    family.Id,
                    before,
                    JsonSerializer.Serialize(new { family.ExpiresAt, Revoked = false })
                );
                // @feature:audit:end
            }
            // @feature:audit:start
            if (ctx.Audit == AuditMode.Required)
                store.AddAudit(entry);
            // @feature:audit:end
            await store.CommitAsync(ct, invalidateCache: false);
        }
        catch
        {
            await store.RollbackAsync(CancellationToken.None);
            throw;
        }
        // @feature:audit:start
        if (ctx.Audit == AuditMode.Optional && entry is not null)
            await OptionalAuditAsync(entry);
        // @feature:audit:end
        if (user is null || plaintext is null)
            throw new ApiException(401, "Invalid or expired refresh token");
        return IssuePair(user, plaintext);
    }

    public async Task LogoutAsync(string suppliedToken, OperationContext ctx, CancellationToken ct)
    {
        var lookup = await store.RefreshTokenAsync(HashRefreshToken(suppliedToken), ct);
        if (lookup is null)
            return;
        // @feature:audit:start
        ActivityLog? entry = null;
        // @feature:audit:end
        await store.BeginSessionAsync(ct);
        try
        {
            var family = await store.LockRefreshFamilyAsync(lookup.FamilyId, ct);
            if (family is not null && family.RevokedAt is null)
            {
                // @feature:audit:start
                var before = JsonSerializer.Serialize(new { family.ExpiresAt, Revoked = false });
                // @feature:audit:end
                var user = await store.UserAsync(family.UserId, ct);
                ctx = ctx with
                {
                    Actor = user is null
                        ? null
                        : new(
                            user.Id,
                            user.Email
                            // @feature:rbac:start
                            ,
                            user.RoleId
                        // @feature:rbac:end
                        ),
                };
                family.RevokedAt = clock.GetUtcNow();
                await store.RevokeRefreshFamilyAsync(family.Id, family.RevokedAt.Value, ct);
                // @feature:audit:start
                entry = Audit(
                    ctx,
                    "LOGOUT",
                    family.Id,
                    before,
                    JsonSerializer.Serialize(new { family.ExpiresAt, Revoked = true })
                );
                if (ctx.Audit == AuditMode.Required)
                    store.AddAudit(entry);
                // @feature:audit:end
            }
            await store.CommitAsync(ct, invalidateCache: false);
        }
        catch
        {
            await store.RollbackAsync(CancellationToken.None);
            throw;
        }
        // @feature:audit:start
        if (ctx.Audit == AuditMode.Optional && entry is not null)
            await OptionalAuditAsync(entry);
        // @feature:audit:end
    }

    public async Task<CurrentUserResult> MeAsync(Guid id, CancellationToken ct)
    {
        var user = await store.UserAsync(id, ct) ?? throw new ApiException(404, "User not found");
        return new(
            user.Id,
            user.Email,
            // @feature:rbac:start
            user.RoleId,
            user.Role.Permissions.Select(p => p.Permission.Name)
                .Order(StringComparer.Ordinal)
                .ToArray(),
            // @feature:rbac:end
            user.CreatedAt,
            user.UpdatedAt
        );
    }

    public async Task<UserResult> UserAsync(Guid id, CancellationToken ct) =>
        Map(await store.UserAsync(id, ct) ?? throw new ApiException(404, "User not found"));

    public async Task<PageResult> UsersAsync(UserQuery query, CancellationToken ct)
    {
        if (
            query.Page < 1
            || query.Limit is < 1 or > 100
            || query.Page > int.MaxValue / Math.Max(1, query.Limit)
        )
            throw new ApiException(400, "Invalid pagination");
        if (query.OrderBy is not (null or "asc" or "desc"))
            throw new ApiException(400, "Invalid orderBy");
        if (query.SortBy is not (null or "email" or "createdAt" or "updatedAt"))
            throw new ApiException(400, "Invalid sortBy");
        if (query.Search?.Length > 255)
            throw new ApiException(400, "Invalid search");
        var fields = (query.Fields ?? "")
            .Split(',')
            .Select(f => f.Trim())
            .Where(f => f.Length > 0)
            .ToHashSet(StringComparer.Ordinal);
        if (query.Fields is { Length: > 255 } || !fields.IsSubsetOf(SelectableUserFields))
            throw new ApiException(
                400,
                "fields must be a comma-separated subset of: "
                    + string.Join(", ", SelectableUserFields)
            );
        var (rows, total) = await store.UsersAsync(query, ct);
        var pages = (int)Math.Ceiling((double)total / query.Limit);
        var projected = rows.Select(u =>
                fields.Count == 0
                    ? new UserProjection(
                        u.Id,
                        u.Email,
                        // @feature:rbac:start
                        u.RoleId,
                        // @feature:rbac:end
                        u.CreatedAt,
                        u.UpdatedAt
                        // @feature:rbac:start
                        ,
                        Map(u).Role
                    // @feature:rbac:end
                    )
                    : new UserProjection(
                        fields.Contains("id") ? u.Id : null,
                        fields.Contains("email") ? u.Email : null
                        // @feature:rbac:start
                        ,
                        fields.Contains("roleId") ? u.RoleId : null
                    // @feature:rbac:end
                    )
            )
            .ToArray();
        return new(
            projected,
            new(query.Page, query.Limit, total, pages, query.Page < pages, query.Page > 1)
        );
    }

    public Task<UserResult> CreateUserAsync(
        string email,
        string password,
        // @feature:rbac:start
        Guid roleId,
        // @feature:rbac:end
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync<UserResult>(
            ctx,
            "CREATE",
            async token =>
            {
                // @feature:rbac:start
                var role =
                    await store.RoleAsync(roleId, token)
                    ?? throw new ApiException(400, "Role not found");
                await EnsureRoleWithinActorAsync(ctx, role, token);
                // @feature:rbac:end
                var user = NewUser(
                    email,
                    password
                    // @feature:rbac:start
                    ,
                    role
                // @feature:rbac:end
                );
                store.AddUser(user);
                var result = Map(user);
                return (result, user.Id, null, JsonSerializer.Serialize(result));
            },
            ct
        );

    public Task<UserResult> UpdateUserAsync(
        Guid id,
        string? email,
        // @feature:rbac:start
        Guid? roleId,
        // @feature:rbac:end
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync(
            ctx,
            "UPDATE",
            async token =>
            {
                var user =
                    await store.UserAsync(id, token)
                    ?? throw new ApiException(404, "User not found");
                // @feature:rbac:start
                await EnsureRoleWithinActorAsync(ctx, user.Role, token);
                // @feature:rbac:end
                var before = JsonSerializer.Serialize(Map(user));
                if (email is not null)
                    user.Email = NormalizeEmail(email);
                // @feature:rbac:start
                if (roleId is not null && roleId.Value != user.RoleId)
                {
                    var nextRole =
                        await store.RoleAsync(roleId.Value, token)
                        ?? throw new ApiException(400, "Role not found");
                    await EnsureRoleWithinActorAsync(ctx, nextRole, token);
                    var holders = await GuardSystemPermissionHoldersAsync(token);
                    user.Role = nextRole;
                    user.RoleId = roleId.Value;
                    await holders();
                    // Access changed: every refresh session must re-authenticate under the new role.
                    await store.RevokeUserSessionsAsync(user.Id, clock.GetUtcNow(), token);
                }
                // @feature:rbac:end
                user.UpdatedAt = clock.GetUtcNow();
                var result = Map(user);
                return (result, id, before, JsonSerializer.Serialize(result));
            },
            ct
        );

    public async Task DeleteUserAsync(Guid id, OperationContext ctx, CancellationToken ct)
    {
        await MutateAsync(
            ctx,
            "DELETE",
            async token =>
            {
                if (ctx.Actor?.Id == id)
                    throw new ApiException(403, "You cannot delete your own account.");
                var user =
                    await store.UserAsync(id, token)
                    ?? throw new ApiException(404, "User not found");
                // @feature:rbac:start
                await EnsureRoleWithinActorAsync(ctx, user.Role, token);
                var holders = await GuardSystemPermissionHoldersAsync(token);
                // @feature:rbac:end
                var before = JsonSerializer.Serialize(Map(user));
                user.DeletedAt = clock.GetUtcNow();
                user.UpdatedAt = clock.GetUtcNow();
                // @feature:rbac:start
                await holders();
                // @feature:rbac:end
                await store.RevokeUserSessionsAsync(user.Id, clock.GetUtcNow(), token);
                return (true, id, before, (string?)null);
            },
            ct
        );
    }

    // @feature:auth:end

    // @feature:rbac:start
    public async Task<IReadOnlyList<RoleResult>> RolesAsync(CancellationToken ct) =>
        (await store.RolesAsync(ct)).Select(r => Map(r)).ToArray();

    public async Task<RoleResult> RoleAsync(Guid id, CancellationToken ct) =>
        Map(await store.RoleAsync(id, ct) ?? throw new ApiException(404, "Role not found"));

    public Task<RoleResult> CreateRoleAsync(
        string name,
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync(
            ctx,
            "CREATE",
            token =>
            {
                token.ThrowIfCancellationRequested();
                name = NormalizeName(name);
                EnsureNotSystemName(SystemRoles, "role", name);
                var role = new Role
                {
                    Name = name,
                    CreatedAt = clock.GetUtcNow(),
                    UpdatedAt = clock.GetUtcNow(),
                };
                store.AddRole(role);
                var result = Map(role, false);
                return Task.FromResult(
                    (result, role.Id, (string?)null, (string?)JsonSerializer.Serialize(result))
                );
            },
            ct
        );

    public Task<RoleResult> UpdateRoleAsync(
        Guid id,
        string? name,
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync(
            ctx,
            "UPDATE",
            async token =>
            {
                var role =
                    await store.RoleAsync(id, token)
                    ?? throw new ApiException(404, "Role not found");
                var before = JsonSerializer.Serialize(Map(role));
                await EnsureRoleWithinActorAsync(ctx, role, token);
                if (name is not null)
                    name = NormalizeName(name);
                if (name is not null && name != role.Name)
                {
                    EnsureNotSystemName(SystemRoles, "role", role.Name);
                    EnsureNotSystemName(SystemRoles, "role", name);
                    role.Name = name;
                }
                role.UpdatedAt = clock.GetUtcNow();
                var result = Map(role, false);
                return (result, id, before, JsonSerializer.Serialize(result));
            },
            ct
        );

    public async Task DeleteRoleAsync(Guid id, OperationContext ctx, CancellationToken ct) =>
        await MutateAsync(
            ctx,
            "DELETE",
            async token =>
            {
                var role =
                    await store.RoleAsync(id, token)
                    ?? throw new ApiException(404, "Role not found");
                EnsureNotSystemName(SystemRoles, "role", role.Name);
                await EnsureRoleWithinActorAsync(ctx, role, token);
                if (await store.HasRoleUsersAsync(id, token))
                    throw new ApiException(409, "Role is assigned to users");
                var before = JsonSerializer.Serialize(Map(role));
                store.RemoveRole(role);
                return (true, id, before, (string?)null);
            },
            ct
        );

    public Task<RoleResult> AssignPermissionsAsync(
        Guid id,
        IReadOnlyList<Guid> ids,
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync(
            ctx,
            "ASSIGN_PERMISSIONS",
            async token =>
            {
                var role =
                    await store.RoleAsync(id, token)
                    ?? throw new ApiException(404, "Role not found");
                var before = JsonSerializer.Serialize(Map(role));
                // Both the permissions being removed and the ones being granted must be within the actor's own.
                await EnsureRoleWithinActorAsync(ctx, role, token);
                await EnsureWithinActorAsync(ctx, ids, token);
                var holders = await GuardSystemPermissionHoldersAsync(token);
                var permissions = new List<Permission>();
                foreach (var permissionId in ids.Distinct())
                    permissions.Add(
                        await store.PermissionAsync(permissionId, token)
                            ?? throw new ApiException(400, "Permission not found")
                    );
                role.Permissions.RemoveAll(p => !ids.Contains(p.PermissionId));
                foreach (
                    var p in permissions.Where(p =>
                        role.Permissions.All(g => g.PermissionId != p.Id)
                    )
                )
                    role.Permissions.Add(
                        new RolePermission
                        {
                            RoleId = id,
                            PermissionId = p.Id,
                            Permission = p,
                            Role = role,
                        }
                    );
                role.UpdatedAt = clock.GetUtcNow();
                await holders();
                var result = Map(role);
                return (result, id, before, JsonSerializer.Serialize(result));
            },
            ct
        );

    public async Task<IReadOnlyList<PermissionResult>> PermissionsAsync(CancellationToken ct) =>
        (await store.PermissionsAsync(ct)).Select(Map).ToArray();

    public async Task<PermissionResult> PermissionAsync(Guid id, CancellationToken ct) =>
        Map(
            await store.PermissionAsync(id, ct)
                ?? throw new ApiException(404, "Permission not found")
        );

    public Task<PermissionResult> CreatePermissionAsync(
        string name,
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync(
            ctx,
            "CREATE",
            async token =>
            {
                name = NormalizeName(name);
                EnsureNotSystemName(SystemPermissions, "permission", name);
                var p = new Permission
                {
                    Name = name,
                    CreatedAt = clock.GetUtcNow(),
                    UpdatedAt = clock.GetUtcNow(),
                };
                store.AddPermission(p);
                // RBAC only: a new permission goes to every role that manages permissions, so its
                // creator and other permission managers can hand it out without a role-name exemption.
                foreach (
                    var role in await store.RolesWithPermissionAsync("manage_permissions", token)
                )
                    role.Permissions.Add(
                        new RolePermission
                        {
                            RoleId = role.Id,
                            PermissionId = p.Id,
                            Permission = p,
                            Role = role,
                        }
                    );
                var result = Map(p);
                return (result, p.Id, (string?)null, (string?)JsonSerializer.Serialize(result));
            },
            ct
        );

    public Task<PermissionResult> UpdatePermissionAsync(
        Guid id,
        string? name,
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync(
            ctx,
            "UPDATE",
            async token =>
            {
                var p =
                    await store.PermissionAsync(id, token)
                    ?? throw new ApiException(404, "Permission not found");
                var before = JsonSerializer.Serialize(Map(p));
                if (name is not null)
                    name = NormalizeName(name);
                EnsureNotSystemName(SystemPermissions, "permission", p.Name);
                EnsureNotSystemName(SystemPermissions, "permission", name);
                await EnsureWithinActorAsync(ctx, [p.Id], token);
                if (name is not null)
                    p.Name = name;
                p.UpdatedAt = clock.GetUtcNow();
                var result = Map(p);
                return (result, id, before, JsonSerializer.Serialize(result));
            },
            ct
        );

    public async Task DeletePermissionAsync(Guid id, OperationContext ctx, CancellationToken ct) =>
        await MutateAsync(
            ctx,
            "DELETE",
            async token =>
            {
                var p =
                    await store.PermissionAsync(id, token)
                    ?? throw new ApiException(404, "Permission not found");
                var before = JsonSerializer.Serialize(Map(p));
                EnsureNotSystemName(SystemPermissions, "permission", p.Name);
                await EnsureWithinActorAsync(ctx, [p.Id], token);
                store.RemovePermission(p);
                return (true, id, before, (string?)null);
            },
            ct
        );

    // @feature:rbac:end

    // @feature:uploads:start
    public Task<bool> IsFileReferencedAsync(string objectKey, CancellationToken ct) =>
        store.IsFileReferencedAsync(objectKey, ct);

    // Only the uploader and root users may read a file; others get 404 so existence is not revealed.
    public async Task<FileResult> FileAsync(Guid id, OperationContext ctx, CancellationToken ct)
    {
        if (ctx.Actor is null)
            throw new ApiException(404, "File not found");
        var file = await store.FileAsync(id, ct);
        var isRoot = false;
        // @feature:rbac:start
        isRoot = await IsRootAsync(ctx.Actor, ct);
        // @feature:rbac:end
        if (file is null || (file.UploaderId != ctx.Actor.Id && !isRoot))
            throw new ApiException(404, "File not found");
        return MapFile(file);
    }

    public Task<FileResult> SaveFileAsync(
        StoredFile file,
        OperationContext ctx,
        CancellationToken ct
    ) =>
        MutateAsync(
            ctx,
            "CREATE",
            token =>
            {
                token.ThrowIfCancellationRequested();
                store.AddFile(file);
                var result = MapFile(file);
                return Task.FromResult(
                    (result, file.Id, (string?)null, (string?)JsonSerializer.Serialize(result))
                );
            },
            ct,
            invalidateCache: false
        );

    // @feature:uploads:end

    public async Task ReadAuditAsync(OperationContext ctx, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        // @feature:audit:start
        if (ctx.Audit == AuditMode.Optional)
            await OptionalAuditAsync(Audit(ctx, "READ", null, null, null));
        // @feature:audit:end
        await Task.CompletedTask;
    }
}
