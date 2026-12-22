using Microsoft.AspNetCore.Mvc;
using ModularBackend.Api.Authorization;
using ModularBackend.Api.Contracts;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:redis:start
using ModularBackend.Infrastructure.Caching;

// @feature:redis:end

namespace ModularBackend.Api.Controllers;

[ApiController, Route("api/roles")]
public sealed class RolesController(
    BackendService service,
    EndpointRegistry registry
    // @feature:redis:start
    ,
    ResponseCache cache
// @feature:redis:end
) : ControllerBase
{
    private OperationContext Context =>
        EndpointFilter.Context(HttpContext, registry.Get(HttpContext));

    [
        HttpGet,
        Endpoint(EndpointId.RoleList),
        EndpointSummary("List roles"),
        ProducesResponseType<Success<IReadOnlyList<RoleResult>>>(200)
    ]
    public async Task<ActionResult<Success<IReadOnlyList<RoleResult>>>> List(CancellationToken ct)
    {
        // @feature:redis:start
        if (registry.Get(HttpContext).Cache == CacheMode.Read)
            return Ok(
                new Success<IReadOnlyList<RoleResult>>(
                    await cache.ReadAsync(
                        "roles:list:" + Context.Actor?.Id,
                        true,
                        service.RolesAsync,
                        rows => rows.All(r => r.Id != Guid.Empty && !string.IsNullOrEmpty(r.Name)),
                        ct
                    )
                )
            );
        // @feature:redis:end
        return Ok(new Success<IReadOnlyList<RoleResult>>(await service.RolesAsync(ct)));
    }

    [
        HttpGet("{id}"),
        Endpoint(EndpointId.RoleGet),
        EndpointSummary("Get role"),
        ProducesResponseType<Success<RoleResult>>(200)
    ]
    public async Task<ActionResult<Success<RoleResult>>> Get(Guid id, CancellationToken ct)
    {
        // @feature:redis:start
        if (registry.Get(HttpContext).Cache == CacheMode.Read)
            return Ok(
                new Success<RoleResult>(
                    await cache.ReadAsync(
                        "role:" + Context.Actor?.Id + ":" + id,
                        true,
                        token => service.RoleAsync(id, token),
                        r => r.Id == id && !string.IsNullOrEmpty(r.Name),
                        ct
                    )
                )
            );
        // @feature:redis:end
        return Ok(new Success<RoleResult>(await service.RoleAsync(id, ct)));
    }

    [
        HttpPost,
        Endpoint(EndpointId.RoleCreate),
        EndpointSummary("Create role"),
        ProducesResponseType<Success<RoleResult>>(201)
    ]
    public async Task<ActionResult<Success<RoleResult>>> Create(
        CreateRoleRequest input,
        CancellationToken ct
    ) =>
        StatusCode(
            201,
            new Success<RoleResult>(await service.CreateRoleAsync(input.Name, Context, ct))
        );

    [
        HttpPatch("{id}"),
        Endpoint(EndpointId.RoleUpdate),
        EndpointSummary("Update role"),
        ProducesResponseType<Success<RoleResult>>(200)
    ]
    public async Task<ActionResult<Success<RoleResult>>> Update(
        Guid id,
        UpdateRoleRequest input,
        CancellationToken ct
    ) => Ok(new Success<RoleResult>(await service.UpdateRoleAsync(id, input.Name, Context, ct)));

    [
        HttpDelete("{id}"),
        Endpoint(EndpointId.RoleDelete),
        EndpointSummary("Delete role"),
        ProducesResponseType(204)
    ]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await service.DeleteRoleAsync(id, Context, ct);
        return NoContent();
    }

    [
        HttpPost("{id}/permissions"),
        Endpoint(EndpointId.RoleAssignPermissions),
        EndpointSummary("Assign permissions"),
        ProducesResponseType<Success<RoleResult>>(200)
    ]
    public async Task<ActionResult<Success<RoleResult>>> Assign(
        Guid id,
        AssignPermissionsRequest input,
        CancellationToken ct
    ) =>
        Ok(
            new Success<RoleResult>(
                await service.AssignPermissionsAsync(id, input.PermissionIds, Context, ct)
            )
        );
}
