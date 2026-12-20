using System.Security.Claims;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:redis:start
using ModularBackend.Infrastructure.Caching;

// @feature:redis:end

namespace ModularBackend.Api.Middleware;

/// <summary>
/// The JWT only proves identity. This loads the user after rate limiting, so a throttled
/// request never reaches the database. The access cache is cleared on every change, so a
/// deleted user or role change takes effect on the next request, not when the token expires.
/// </summary>
public sealed class ActiveUserMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(
        HttpContext http,
        // @feature:redis:start
        EndpointRegistry registry,
        AccessCache<ActiveUser> users,
        // @feature:redis:end
        IBackendStore store
    )
    {
        if (
            http.User.Identity?.IsAuthenticated != true
            || http.GetEndpoint()?.Metadata.GetMetadata<EndpointAttribute>() is null
        )
        {
            await next(http);
            return;
        }
        var user = Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            ? await FindAsync(id)
            : null;
        if (user is null)
        {
            http.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await http.Response.WriteAsJsonAsync(
                new Failure("Unauthorized", []),
                http.RequestAborted
            );
            return;
        }
        if (http.User.Identity is ClaimsIdentity identity)
        {
            // @feature:rbac:start
            foreach (var claim in identity.FindAll("roleId").ToArray())
                identity.RemoveClaim(claim);
            identity.AddClaim(new Claim("roleId", user.RoleId.ToString()));
            // @feature:rbac:end
            foreach (var claim in identity.FindAll(ClaimTypes.Email).ToArray())
                identity.RemoveClaim(claim);
            identity.AddClaim(new Claim(ClaimTypes.Email, user.Email));
        }
        await next(http);

        Task<ActiveUser?> FindAsync(Guid userId)
        {
            // @feature:redis:start
            if (!registry.Get(http).Live)
                return users.GetAsync(
                    userId,
                    store,
                    (source, ct) => LoadAsync(source, userId, ct),
                    http.RequestAborted
                );
            // @feature:redis:end
            return LoadAsync(store, userId, http.RequestAborted);
        }
    }

    private static async Task<ActiveUser?> LoadAsync(
        IBackendStore store,
        Guid id,
        CancellationToken ct
    ) =>
        await store.UserAsync(id, ct) is { } user
            ? new ActiveUser(
                // @feature:rbac:start
                user.RoleId,
                // @feature:rbac:end
                user.Email
            )
            : null;
}
