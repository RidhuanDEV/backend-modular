using System.Security.Claims;
// @feature:rbac:start
using Microsoft.AspNetCore.Authorization;
// @feature:rbac:end
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:redis && auth:start
using ModularBackend.Infrastructure.Caching;

// @feature:redis && auth:end

namespace ModularBackend.Api.Authorization;

// @feature:rbac:start
public sealed record PermissionRequirement(string Permission) : IAuthorizationRequirement;

public sealed class PermissionHandler(
    // @feature:redis:start
    EndpointRegistry registry,
    AccessCache<RoleGrants> roles,
    // @feature:redis:end
    IBackendStore store,
    IHttpContextAccessor accessor
) : AuthorizationHandler<PermissionRequirement>
{
    protected override async Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        PermissionRequirement requirement
    )
    {
        var http = accessor.HttpContext;
        var aborted = http?.RequestAborted ?? CancellationToken.None;
        // @feature:redis:start
        // ActiveUserMiddleware has replaced the token's role claim with the current role.
        if (
            http is not null
            && !registry.Get(http).Live
            && Guid.TryParse(context.User.FindFirstValue("roleId"), out var roleId)
        )
        {
            var role = await roles.GetAsync(
                roleId,
                store,
                async (source, ct) =>
                    await source.RoleAsync(roleId, ct) is { } found
                        ? new RoleGrants([.. found.Permissions.Select(p => p.Permission.Name)])
                        : null,
                aborted
            );
            if (role?.Permissions.Contains(requirement.Permission) == true)
                context.Succeed(requirement);
            return;
        }
        // @feature:redis:end
        if (
            Guid.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            && await store.HasPermissionAsync(id, requirement.Permission, aborted)
        )
            context.Succeed(requirement);
    }
}

// @feature:rbac:end

public sealed class EndpointFilter(
    EndpointRegistry registry,
    // @feature:rbac:start
    IAuthorizationService authorization,
    // @feature:rbac:end
    // @feature:redis && auth:start
    AccessCache<ActiveUser> users,
    // @feature:redis && auth:end
    // @feature:redis && rbac:start
    AccessCache<RoleGrants> roles,
    // @feature:redis && rbac:end
    BackendService service,
    ILogger<EndpointFilter> logger
) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(
        ActionExecutingContext context,
        ActionExecutionDelegate next
    )
    {
        var policy = registry.Get(context.HttpContext);
        System.Diagnostics.Activity.Current?.SetTag("operationId", policy.WireId);
        using var scope = logger.BeginScope(
            new Dictionary<string, string>
            {
                ["EndpointId"] = policy.WireId,
                ["ActorId"] =
                    context.HttpContext.User.FindFirstValue(ClaimTypes.NameIdentifier)
                    ?? "anonymous",
            }
        );
        // @feature:auth:start
        if (!policy.Public)
        {
            if (context.HttpContext.User.Identity?.IsAuthenticated != true)
            {
                context.Result = new ObjectResult(new Failure("Unauthorized", []))
                {
                    StatusCode = 401,
                };
                return;
            }
            // @feature:rbac:start
            if (
                policy.Permission.Length > 0
                && !(
                    await authorization.AuthorizeAsync(
                        context.HttpContext.User,
                        null,
                        policy.Permission
                    )
                ).Succeeded
            )
            {
                context.Result = new ObjectResult(new Failure("Forbidden", []))
                {
                    StatusCode = 403,
                };
                return;
            }
            // @feature:rbac:end
        }
        // @feature:auth:end
        if (QueryParameters.Problem(context) is { } problem)
        {
            context.Result = new BadRequestObjectResult(new Failure(problem, []));
            return;
        }
        var result = await next();
        // @feature:redis && auth:start
        if (result.Exception is null && policy.Method != "GET")
            await ClearAccessAsync(context.HttpContext, policy);
        // @feature:redis && auth:end
        if (result.Exception is null && policy.Method == "GET")
            await service.ReadAuditAsync(
                Context(context.HttpContext, policy),
                context.HttpContext.RequestAborted
            );
    }

    // @feature:redis && auth:start
    // Runs after the change commits, so the next request on any instance sees it.
    private async Task ClearAccessAsync(HttpContext http, EndpointPolicy policy)
    {
        if (
            policy.Module == "user"
            && Guid.TryParse(http.GetRouteValue("id")?.ToString(), out var userId)
        )
            await users.ClearAsync(userId);
        // @feature:rbac:start
        // Renaming or deleting one permission can affect any role, so all roles share a marker.
        if (policy.Module is "roles" or "permissions")
            await roles.ClearAsync();
        // @feature:rbac:end
    }

    // @feature:redis && auth:end

    public static OperationContext Context(HttpContext http, EndpointPolicy policy)
    {
        Actor? actor = null;
        if (
            Guid.TryParse(http.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            // @feature:rbac:start
            && Guid.TryParse(http.User.FindFirstValue("roleId"), out var roleId)
        // @feature:rbac:end
        )
            actor = new(
                id,
                http.User.FindFirstValue(ClaimTypes.Email) ?? ""
                // @feature:rbac:start
                ,
                roleId
            // @feature:rbac:end
            );
        return new(policy.WireId, policy.Module, policy.Audit, actor, http.TraceIdentifier);
    }
}
