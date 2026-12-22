using Microsoft.AspNetCore.Mvc;
using ModularBackend.Api.Authorization;
using ModularBackend.Api.Contracts;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:redis:start
using ModularBackend.Infrastructure.Caching;

// @feature:redis:end

namespace ModularBackend.Api.Controllers;

[ApiController, Route("api/users")]
public sealed class UsersController(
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

    // @feature:redis:start
    private bool Cached => registry.Get(HttpContext).Cache == CacheMode.Read;

    // @feature:redis:end

    [
        HttpGet,
        Endpoint(EndpointId.UserList),
        EndpointSummary("List users"),
        ProducesResponseType<Success<IReadOnlyList<UserProjection>>>(200)
    ]
    public async Task<ActionResult<Success<IReadOnlyList<UserProjection>>>> List(
        [FromQuery] UserQuery query,
        CancellationToken ct
    )
    {
        // @feature:redis:start
        if (Cached)
        {
            var key =
                "users:"
                + Context.Actor?.Id
                + ":"
                + Convert.ToHexString(
                    System.Security.Cryptography.SHA256.HashData(
                        System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(query)
                    )
                );
            var cached = await cache.ReadAsync(
                key,
                true,
                token => service.UsersAsync(query, token),
                p =>
                    p.Meta is not null
                    && p.Meta.Limit > 0
                    && p.Data is not null
                    && p.Data.All(u =>
                        (
                            u.Id is not null
                            || u.Email is not null
                            // @feature:rbac:start
                            || u.RoleId is not null
                        // @feature:rbac:end
                        )
                        && u.Id != Guid.Empty
                        && (u.Email is null || u.Email.Length > 0)
                    ),
                ct
            );
            return Ok(new Success<IReadOnlyList<UserProjection>>(cached.Data, cached.Meta));
        }
        // @feature:redis:end
        var result = await service.UsersAsync(query, ct);
        return Ok(new Success<IReadOnlyList<UserProjection>>(result.Data, result.Meta));
    }

    [
        HttpGet("{id}"),
        Endpoint(EndpointId.UserGet),
        EndpointSummary("Get user"),
        ProducesResponseType<Success<UserResult>>(200)
    ]
    public async Task<ActionResult<Success<UserResult>>> Get(Guid id, CancellationToken ct)
    {
        // @feature:redis:start
        if (Cached)
        {
            var value = await cache.ReadAsync(
                "user:" + Context.Actor?.Id + ":" + id,
                true,
                token => service.UserAsync(id, token),
                u => u.Id == id && !string.IsNullOrEmpty(u.Email),
                ct
            );
            return Ok(new Success<UserResult>(value));
        }
        // @feature:redis:end
        return Ok(new Success<UserResult>(await service.UserAsync(id, ct)));
    }

    [
        HttpPost,
        Endpoint(EndpointId.UserCreate),
        EndpointSummary("Create user"),
        ProducesResponseType<Success<UserResult>>(201)
    ]
    public async Task<ActionResult<Success<UserResult>>> Create(
        CreateUserRequest input,
        CancellationToken ct
    ) =>
        StatusCode(
            201,
            new Success<UserResult>(
                await service.CreateUserAsync(
                    input.Email,
                    input.Password,
                    // @feature:rbac:start
                    input.RoleId,
                    // @feature:rbac:end
                    Context,
                    ct
                )
            )
        );

    [
        HttpPatch("{id}"),
        Endpoint(EndpointId.UserUpdate),
        EndpointSummary("Update user"),
        ProducesResponseType<Success<UserResult>>(200)
    ]
    public async Task<ActionResult<Success<UserResult>>> Update(
        Guid id,
        UpdateUserRequest input,
        CancellationToken ct
    ) =>
        Ok(
            new Success<UserResult>(
                await service.UpdateUserAsync(
                    id,
                    input.Email,
                    // @feature:rbac:start
                    input.RoleId,
                    // @feature:rbac:end
                    Context,
                    ct
                )
            )
        );

    [
        HttpDelete("{id}"),
        Endpoint(EndpointId.UserDelete),
        EndpointSummary("Delete user"),
        ProducesResponseType(204)
    ]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await service.DeleteUserAsync(id, Context, ct);
        return NoContent();
    }
}
