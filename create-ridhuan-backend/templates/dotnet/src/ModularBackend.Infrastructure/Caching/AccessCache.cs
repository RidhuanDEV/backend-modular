// @feature:auth:start
using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ModularBackend.Application;
using ModularBackend.Infrastructure.Configuration;
using StackExchange.Redis;

namespace ModularBackend.Infrastructure.Caching;

/// <summary>
/// Caches access facts until they change. Every entry stores the marker that was current
/// before its database read, and <see cref="ClearAsync"/> replaces the marker. A slow request
/// therefore cannot write old access back after an administrator's change. The lifetime only
/// matters when clearing cannot reach Redis.
/// </summary>
/// <param name="sharedMarker">One marker for all entries, for changes that can affect any of them.</param>
public sealed class AccessCache<T>(
    RedisConnection redis,
    IServiceScopeFactory scopes,
    IOptions<CacheOptions> options,
    ILogger<AccessCache<T>> logger,
    string name,
    bool sharedMarker = false
)
    where T : class
{
    private const int ClearAttempts = 3;
    private static readonly TimeSpan ReadTimeout = TimeSpan.FromMilliseconds(200);
    private static readonly TimeSpan ClearTimeout = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan LoadTimeout = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan Pause = TimeSpan.FromSeconds(1);

    // Markers outlive every entry written under an older marker.
    private static readonly TimeSpan MarkerGrace = TimeSpan.FromMinutes(5);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
    };

    private sealed record Entry(string Marker, T Value);

    private readonly ConcurrentDictionary<string, Lazy<Task<T?>>> loading = new();
    private readonly string prefix = options.Value.Prefix + ":access:v1:" + name;
    private readonly TimeSpan lifetime = TimeSpan.FromSeconds(options.Value.AccessTtlSeconds);
    private long pausedUntil;

    /// <param name="store">The caller's own store, used when the answer is not shared.</param>
    public async Task<T?> GetAsync(
        Guid id,
        IBackendStore store,
        Func<IBackendStore, CancellationToken, Task<T?>> load,
        CancellationToken ct
    )
    {
        if (!options.Value.Enabled || Environment.TickCount64 < Interlocked.Read(ref pausedUntil))
            return await load(store, ct);
        string marker;
        RedisValue raw;
        try
        {
            var found = await redis
                .Database.StringGetAsync([MarkerKey(id), ValueKey(id)])
                .WaitAsync(ReadTimeout, ct);
            marker = found[0].ToString();
            raw = found[1];
        }
        catch (Exception ex) when (IsUnavailable(ex))
        {
            // Never grant access from a failed read. Skip Redis briefly so an outage adds no delay.
            Interlocked.Exchange(
                ref pausedUntil,
                Environment.TickCount64 + (long)Pause.TotalMilliseconds
            );
            logger.LogWarning(
                "Access cache unavailable; using database: {ErrorType}",
                ex.GetType().Name
            );
            return await load(store, ct);
        }
        if (Parse(raw) is { } entry && entry.Marker == marker)
            return entry.Value;

        // The marker is part of the key, so nobody joins a read that began before a change.
        var key = id + ":" + marker;
        var shared = loading.GetOrAdd(
            key,
            _ => new Lazy<Task<T?>>(() => FillAsync(key, id, marker, load))
        );
        return await shared.Value.WaitAsync(ct);
    }

    /// <summary>Call after the transaction commits. The change is already saved, so this never throws.</summary>
    public async Task ClearAsync(Guid id = default)
    {
        if (!options.Value.Enabled)
            return;
        for (var attempt = 1; attempt <= ClearAttempts; attempt++)
            try
            {
                await redis
                    .Database.StringSetAsync(
                        MarkerKey(id),
                        Guid.NewGuid().ToString("N"),
                        lifetime + MarkerGrace
                    )
                    .WaitAsync(ClearTimeout);
                return;
            }
            catch (Exception ex) when (IsUnavailable(ex))
            {
                logger.LogError(
                    "Access cache could not be cleared (attempt {Attempt}); stale for at most {Lifetime}: {ErrorType}",
                    attempt,
                    lifetime,
                    ex.GetType().Name
                );
            }
    }

    // Shared by several requests, so it must not use the first caller's scoped store or cancellation.
    private async Task<T?> FillAsync(
        string key,
        Guid id,
        string marker,
        Func<IBackendStore, CancellationToken, Task<T?>> load
    )
    {
        // Return the pending task before any work, so the entry exists when it is removed below.
        await Task.Yield();
        try
        {
            using var timeout = new CancellationTokenSource(LoadTimeout);
            await using var scope = scopes.CreateAsyncScope();
            var value = await load(
                scope.ServiceProvider.GetRequiredService<IBackendStore>(),
                timeout.Token
            );
            // Missing users are not cached: only a positive answer is worth repeating.
            if (value is null)
                return null;
            var spread = Random.Shared.Next((int)lifetime.TotalMilliseconds / 10 + 1);
            try
            {
                await redis
                    .Database.StringSetAsync(
                        ValueKey(id),
                        JsonSerializer.Serialize(new Entry(marker, value), Json),
                        lifetime - TimeSpan.FromMilliseconds(spread)
                    )
                    .WaitAsync(ReadTimeout, CancellationToken.None);
            }
            catch (Exception ex) when (IsUnavailable(ex))
            {
                logger.LogWarning("Access cache write failed: {ErrorType}", ex.GetType().Name);
            }
            return value;
        }
        finally
        {
            loading.TryRemove(key, out _);
        }
    }

    private static Entry? Parse(RedisValue raw)
    {
        if (raw.IsNull)
            return null;
        try
        {
            return JsonSerializer.Deserialize<Entry>(raw.ToString(), Json);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static bool IsUnavailable(Exception ex) => ex is RedisException or TimeoutException;

    private string MarkerKey(Guid id) =>
        prefix + ":marker:" + (sharedMarker ? "all" : id.ToString("N"));

    private string ValueKey(Guid id) => prefix + ":value:" + id.ToString("N");
}
// @feature:auth:end
