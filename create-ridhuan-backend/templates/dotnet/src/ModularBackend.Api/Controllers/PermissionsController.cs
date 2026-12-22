using Microsoft.AspNetCore.Mvc;
using ModularBackend.Api.Authorization;
using ModularBackend.Api.Contracts;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:redis:start
using ModularBackend.Infrastructure.Caching;

// @feature:redis:end

namespace ModularBackend.Api.Controllers;

[ApiController, Route("api/permissions")]
public sealed class PermissionsController(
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
        Endpoint(EndpointId.PermissionList),
        EndpointSummary("List permissions"),
        ProducesResponseType<Success<IReadOnlyList<PermissionResult>>>(200)
    ]
    public async Task<ActionResult<Success<IReadOnlyList<PermissionResult>>>> List(
        CancellationToken ct
    )
    {
        // @feature:redis:start
        if (registry.Get(HttpContext).Cache == CacheMode.Read)
            return Ok(
                new Success<IReadOnlyList<PermissionResult>>(
                    await cache.ReadAsync(
                        "permissions:list:" + Context.Actor?.Id,
                        true,
                        service.PermissionsAsync,
                        rows => rows.All(r => r.Id != Guid.Empty && !string.IsNullOrEmpty(r.Name)),
                        ct
                    )
                )
            );
        // @feature:redis:end
        return Ok(new Success<IReadOnlyList<PermissionResult>>(await service.PermissionsAsync(ct)));
    }

    [
        HttpGet("{id}"),
        Endpoint(EndpointId.PermissionGet),
        EndpointSummary("Get permission"),
        ProducesResponseType<Success<PermissionResult>>(200)
    ]
    public async Task<ActionResult<Success<PermissionResult>>> Get(Guid id, CancellationToken ct)
    {
        // @feature:redis:start
        if (registry.Get(HttpContext).Cache == CacheMode.Read)
            return Ok(
                new Success<PermissionResult>(
                    await cache.ReadAsync(
                        "permission:" + Context.Actor?.Id + ":" + id,
                        true,
                        token => service.PermissionAsync(id, token),
                        r => r.Id == id && !string.IsNullOrEmpty(r.Name),
                        ct
                    )
                )
            );
        // @feature:redis:end
        return Ok(new Success<PermissionResult>(await service.PermissionAsync(id, ct)));
    }

    [
        HttpPost,
        Endpoint(EndpointId.PermissionCreate),
        EndpointSummary("Create permission"),
        ProducesResponseType<Success<PermissionResult>>(201)
    ]
    public async Task<ActionResult<Success<PermissionResult>>> Create(
        CreatePermissionRequest input,
        CancellationToken ct
    ) =>
        StatusCode(
            201,
            new Success<PermissionResult>(
                await service.CreatePermissionAsync(input.Name, Context, ct)
            )
        );

    [
        HttpPatch("{id}"),
        Endpoint(EndpointId.PermissionUpdate),
        EndpointSummary("Update permission"),
        ProducesResponseType<Success<PermissionResult>>(200)
    ]
    public async Task<ActionResult<Success<PermissionResult>>> Update(
        Guid id,
        UpdatePermissionRequest input,
        CancellationToken ct
    ) =>
        Ok(
            new Success<PermissionResult>(
                await service.UpdatePermissionAsync(id, input.Name, Context, ct)
            )
        );

    [
        HttpDelete("{id}"),
        Endpoint(EndpointId.PermissionDelete),
        EndpointSummary("Delete permission"),
        ProducesResponseType(204)
    ]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await service.DeletePermissionAsync(id, Context, ct);
        return NoContent();
    }
}
