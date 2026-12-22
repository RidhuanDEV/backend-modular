using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
// @feature:redis:start
using Microsoft.Extensions.Options;
// @feature:redis:end
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:redis:start
using ModularBackend.Infrastructure.Caching;
using ModularBackend.Infrastructure.Configuration;
// @feature:redis:end
using ModularBackend.Infrastructure.Persistence;

namespace ModularBackend.Api.Controllers;

[ApiController]
public sealed class SystemController(
    BackendDbContext db
    // @feature:redis:start
    ,
    RedisConnection redis,
    IOptions<RateOptions> rate
// @feature:redis:end
) : ControllerBase
{
    [
        HttpGet("health"),
        Endpoint(EndpointId.HealthGet),
        EndpointSummary("Health check"),
        ProducesResponseType<Success<StatusResult>>(200)
    ]
    public ActionResult<Success<StatusResult>> Health() => Ok(new Success<StatusResult>(new("ok")));

    [
        HttpGet("live"),
        Endpoint(EndpointId.LiveGet),
        EndpointSummary("Process liveness"),
        ProducesResponseType<Success<StatusResult>>(200)
    ]
    public ActionResult<Success<StatusResult>> Live() => Ok(new Success<StatusResult>(new("ok")));

    [
        HttpGet("ready"),
        Endpoint(EndpointId.ReadyGet),
        EndpointSummary("Dependency readiness"),
        ProducesResponseType<Success<StatusResult>>(200)
    ]
    public async Task<ActionResult<Success<StatusResult>>> Ready(CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(2));
        try
        {
            if (!await db.Database.CanConnectAsync(timeout.Token))
                throw new ApiException(503, "Service unavailable");
            // @feature:redis:start
            if (rate.Value.Store == "redis")
                await redis.Database.PingAsync().WaitAsync(timeout.Token);
            // @feature:redis:end
        }
        catch (Exception ex) when (ex is not ApiException)
        {
            throw new ApiException(503, "Service unavailable");
        }
        return Ok(new Success<StatusResult>(new("ok")));
    }
}
