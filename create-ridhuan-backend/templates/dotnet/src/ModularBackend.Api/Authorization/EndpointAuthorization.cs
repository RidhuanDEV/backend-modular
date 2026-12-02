using System.Security.Claims;
// @feature:rbac:start
using Microsoft.AspNetCore.Authorization;
// @feature:rbac:end
// @feature:auth:start
using Microsoft.AspNetCore.Mvc;
// @feature:auth:end
using Microsoft.AspNetCore.Mvc.Filters;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;

namespace ModularBackend.Api.Authorization;

// @feature:rbac:start
public sealed record PermissionRequirement(string Permission) : IAuthorizationRequirement;

public sealed class PermissionHandler(IBackendStore store, IHttpContextAccessor accessor)
    : AuthorizationHandler<PermissionRequirement>
{
    protected override async Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        PermissionRequirement requirement
    )
    {
        if (
            Guid.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            && await store.HasPermissionAsync(
                id,
                requirement.Permission,
                accessor.HttpContext?.RequestAborted ?? CancellationToken.None
            )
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
        var result = await next();
        if (result.Exception is null && policy.Method == "GET")
            await service.ReadAuditAsync(
                Context(context.HttpContext, policy),
                context.HttpContext.RequestAborted
            );
    }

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
