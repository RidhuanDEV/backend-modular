using System.Diagnostics;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
// @feature:otel:start
using ModularBackend.Infrastructure.Observability;

// @feature:otel:end

namespace ModularBackend.Api.Middleware;

public sealed class ErrorMiddleware(
    RequestDelegate next,
    ILogger<ErrorMiddleware> logger,
    EndpointRegistry registry
)
{
    public async Task InvokeAsync(HttpContext context)
    {
        var supplied = context.Request.Headers["X-Request-ID"].ToString();
        context.TraceIdentifier =
            supplied.Length is > 0 and <= 64
            && supplied.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')
                ? supplied
                : Guid.NewGuid().ToString("N");
        context.Response.Headers["X-Request-ID"] = context.TraceIdentifier;
        context.Response.OnStarting(() =>
        {
            // RFC 9110 requires a challenge on every 401.
            if (context.Response.StatusCode == StatusCodes.Status401Unauthorized)
                context.Response.Headers.WWWAuthenticate = "Bearer";
            return Task.CompletedTask;
        });
        // @feature:otel:start
        using var activity = BackendTelemetry.Source.StartActivity(
            "http.server",
            ActivityKind.Server
        );
        // @feature:otel:end
        using var scope = logger.BeginScope(
            new Dictionary<string, string>
            {
                ["RequestId"] = context.TraceIdentifier,
                ["TraceId"] = Activity.Current?.TraceId.ToString() ?? "",
                ["SpanId"] = Activity.Current?.SpanId.ToString() ?? "",
            }
        );
        var timer = Stopwatch.StartNew();
        try
        {
            await next(context);
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            context.Abort();
        }
        catch (Exception ex)
        {
            if (context.Response.HasStarted)
            {
                context.Abort();
                return;
            }
            context.Response.Clear();
            context.Response.Headers["X-Request-ID"] = context.TraceIdentifier;
            context.Response.StatusCode = ex switch
            {
                ApiException api => api.Status,
                BadHttpRequestException bad => bad.StatusCode,
                _ when IsDatabaseOutage(ex) => 503,
                Npgsql.NpgsqlException => 503,
                MySql.Data.MySqlClient.MySqlException => 503,
                InvalidDataException => 400,
                _ => 500,
            };
            if (context.Response.StatusCode >= 500)
                logger.LogError(
                    "Request failed: {ErrorType}; {RootErrorType}; {ErrorOrigin}",
                    ex.GetType().Name,
                    ex.GetBaseException().GetType().Name,
                    ex.TargetSite?.DeclaringType?.FullName + "." + ex.TargetSite?.Name
                );
            var message =
                ex is ApiException known && known.Status < 500
                    ? known.Message
                    : context.Response.StatusCode switch
                    {
                        413 => "Request body too large",
                        400 => "Invalid request",
                        503 => "Service unavailable",
                        _ => "Internal server error",
                    };
            await context.Response.WriteAsJsonAsync(
                new Failure(message, []),
                context.RequestAborted
            );
        }
        finally
        {
            var operation = context.GetEndpoint()?.Metadata.GetMetadata<EndpointAttribute>()
                is { } metadata
                ? registry.Policies[metadata.Id].WireId
                : "unregistered";
            // @feature:otel:start
            activity?.SetTag("operationId", operation);
            activity?.SetTag("status", context.Response.StatusCode);
            if (context.Response.StatusCode >= 500)
                activity?.SetStatus(ActivityStatusCode.Error);
            var tags = new TagList
            {
                { "operationId", operation },
                { "status", context.Response.StatusCode },
            };
            BackendTelemetry.Requests.Add(1, tags);
            BackendTelemetry.Duration.Record(timer.Elapsed.TotalSeconds, tags);
            if (context.Response.StatusCode >= 500)
                BackendTelemetry.Errors.Add(1, tags);
            // @feature:otel:end
            logger.LogInformation(
                "HTTP {Method} {Status} in {DurationMs}ms; {EndpointId}",
                context.Request.Method,
                context.Response.StatusCode,
                timer.ElapsedMilliseconds,
                operation
            );
        }
    }

    // EF Core and the retry strategy wrap connection failures, so look through the causes.
    private static bool IsDatabaseOutage(Exception? error) =>
        error switch
        {
            null => false,
            Npgsql.PostgresException server => server.SqlState == "53300"
                || server.SqlState.StartsWith("08", StringComparison.Ordinal)
                || server.SqlState.StartsWith("57P", StringComparison.Ordinal),
            Npgsql.NpgsqlException => true,
            MySql.Data.MySqlClient.MySqlException server => server.Number
                is 0
                    or 1040
                    or 1042
                    or 1053,
            _ => IsDatabaseOutage(error.InnerException),
        };
}
