using System.Data.Common;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using ModularBackend.Api.Authorization;
using ModularBackend.Api.Contracts;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:otel:start
using ModularBackend.Infrastructure.Observability;

// @feature:otel:end

namespace ModularBackend.Api.Controllers;

public sealed class NotificationStreamLimiter
{
    public const int MaxPerUser = 2;
    public const int MaxGlobal = 32;

    private readonly Lock sync = new();
    private readonly Dictionary<Guid, int> byUser = [];
    private int total;

    public bool TryAcquire(Guid actorId, out int statusCode)
    {
        lock (sync)
        {
            if (byUser.TryGetValue(actorId, out var count) && count >= MaxPerUser)
            {
                statusCode = StatusCodes.Status429TooManyRequests;
                return false;
            }
            if (total >= MaxGlobal)
            {
                statusCode = StatusCodes.Status503ServiceUnavailable;
                return false;
            }
            byUser[actorId] = count + 1;
            total++;
            statusCode = 0;
            return true;
        }
    }

    public void Release(Guid actorId)
    {
        lock (sync)
        {
            if (byUser.TryGetValue(actorId, out var count))
            {
                if (count > 1)
                    byUser[actorId] = count - 1;
                else
                    byUser.Remove(actorId);
            }
            if (total > 0)
                total--;
        }
    }
}

[ApiController, Route("api/notifications")]
public sealed class NotificationsController(
    NotificationService service,
    EndpointRegistry registry,
    NotificationStreamLimiter streamLimiter,
    ILogger<NotificationsController> logger
) : ControllerBase
{
    private static readonly JsonSerializerOptions StreamJson = new(JsonSerializerDefaults.Web);

    private OperationContext Context =>
        EndpointFilter.Context(HttpContext, registry.Get(HttpContext));

    [
        HttpPost,
        Endpoint(EndpointId.NotificationCreate),
        EndpointSummary("Create notification"),
        ProducesResponseType<Success<NotificationResult>>(201)
    ]
    public async Task<ActionResult<Success<NotificationResult>>> Create(
        CreateNotificationRequest input,
        CancellationToken ct
    ) =>
        StatusCode(
            201,
            new Success<NotificationResult>(
                await service.CreateAsync(
                    input.RecipientId,
                    input.Title,
                    input.Body,
                    input.SendEmail,
                    Context,
                    ct
                )
            )
        );

    [
        HttpGet,
        Endpoint(EndpointId.NotificationList),
        EndpointSummary("List own notifications"),
        ProducesResponseType<Success<IReadOnlyList<NotificationResult>>>(200)
    ]
    public async Task<ActionResult<Success<IReadOnlyList<NotificationResult>>>> List(
        [FromQuery] Guid? cursor,
        CancellationToken ct
    )
    {
        var page = await service.PageAsync(
            Context.Actor?.Id ?? throw new ApiException(401, "Unauthorized"),
            cursor,
            ct
        );
        if (page.Next is { } next)
            Response.Headers["X-Next-Cursor"] = next.ToString("D");
        return Ok(new Success<IReadOnlyList<NotificationResult>>(page.Items));
    }

    [
        HttpPatch("{id}/read"),
        Endpoint(EndpointId.NotificationRead),
        EndpointSummary("Mark own notification read"),
        ProducesResponseType<Success<NotificationResult>>(200)
    ]
    public async Task<ActionResult<Success<NotificationResult>>> Read(
        Guid id,
        CancellationToken ct
    ) => Ok(new Success<NotificationResult>(await service.MarkReadAsync(id, Context, ct)));

    [
        HttpGet("stream"),
        Endpoint(EndpointId.NotificationStream),
        EndpointSummary("Stream own notifications"),
        Produces("text/event-stream")
    ]
    public async Task Stream(CancellationToken ct)
    {
        var actorId = Context.Actor?.Id ?? throw new ApiException(401, "Unauthorized");
        var expiresAt = long.TryParse(User.FindFirst("exp")?.Value, out var seconds)
            ? DateTimeOffset.FromUnixTimeSeconds(seconds)
            : throw new ApiException(401, "Invalid access token");
        var rawCursor = Request.Headers["Last-Event-ID"].ToString();
        if (rawCursor.Length > 0 && !Guid.TryParseExact(rawCursor, "D", out _))
            throw new ApiException(400, "Invalid notification cursor");
        var unreadOnly = rawCursor.Length == 0;
        var cursor = await service.CursorAsync(
            actorId,
            rawCursor.Length == 0 ? null : Guid.Parse(rawCursor),
            ct
        );
        if (!streamLimiter.TryAcquire(actorId, out var rejectionStatus))
            throw new ApiException(
                rejectionStatus,
                rejectionStatus == StatusCodes.Status429TooManyRequests
                    ? "Too many notification streams"
                    : "Notification stream capacity reached"
            );
        try
        {
            Response.StatusCode = 200;
            Response.Headers.ContentType = "text/event-stream";
            Response.Headers.CacheControl = "no-cache, no-transform";
            Response.Headers["X-Accel-Buffering"] = "no";
            await Response.StartAsync(ct);
            using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(ct);
            lifetime.CancelAfter(
                TimeSpan.FromMinutes(14) < expiresAt - TimeProvider.System.GetUtcNow()
                    ? TimeSpan.FromMinutes(14)
                    : TimeSpan.FromTicks(
                        Math.Max(1, (expiresAt - TimeProvider.System.GetUtcNow()).Ticks)
                    )
            );
            using var timer = new PeriodicTimer(TimeSpan.FromSeconds(3));
            var lastHeartbeat = TimeProvider.System.GetUtcNow();
            // @feature:otel:start
            BackendTelemetry.Sse.Add(1);
            // @feature:otel:end
            try
            {
                do
                {
                    var rows = await service.StreamBatchAsync(
                        actorId,
                        cursor,
                        lifetime.Token,
                        unreadOnly
                    );
                    if (rows is null)
                        break;
                    foreach (var row in rows)
                    {
                        await Response.WriteAsync(
                            $"id: {row.Item.Id}\nevent: notification\ndata: {JsonSerializer.Serialize(row.Item, StreamJson)}\n\n",
                            lifetime.Token
                        );
                        await Response.Body.FlushAsync(lifetime.Token);
                        cursor = row.Sequence;
                    }
                    if (TimeProvider.System.GetUtcNow() - lastHeartbeat >= TimeSpan.FromSeconds(15))
                    {
                        await Response.WriteAsync(": heartbeat\n\n", lifetime.Token);
                        lastHeartbeat = TimeProvider.System.GetUtcNow();
                    }
                    await Response.Body.FlushAsync(lifetime.Token);
                    if (rows.Count == 50)
                        continue;
                    if (!await timer.WaitForNextTickAsync(lifetime.Token))
                        break;
                } while (!lifetime.IsCancellationRequested);
            }
            catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { }
            catch (Exception ex) when (ex is DbException || ex.InnerException is DbException)
            {
                // Headers have already been sent. End the stream cleanly so the
                // client can resume from its last UUID once persistence recovers.
                logger.LogWarning(
                    "Notification stream closed: persistence unavailable; {ErrorType}",
                    ex.GetType().Name
                );
            }
            finally
            {
                // @feature:otel:start
                BackendTelemetry.Sse.Add(-1);
                // @feature:otel:end
            }
        }
        finally
        {
            streamLimiter.Release(actorId);
        }
    }
}
