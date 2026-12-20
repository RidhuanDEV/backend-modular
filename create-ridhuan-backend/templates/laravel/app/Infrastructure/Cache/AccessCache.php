<?php

declare(strict_types=1);

namespace App\Infrastructure\Cache;

use App\Modules\Users\Models\User;
// @feature:rbac:start
use App\Modules\Users\Policies\AccessPolicy;
// @feature:rbac:end
use App\Support\Config\Settings;
use Closure;
use Illuminate\Contracts\Cache\Repository;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Caches access facts until they change. Every entry stores the marker that was
 * current before its database read, and clearing replaces the marker. A slow
 * request therefore cannot write old access back after an administrator's change.
 * The lifetime only matters when clearing cannot reach Redis. Endpoints marked
 * `live` in the registry never read from here.
 */
final class AccessCache
{
    private const CLEAR_ATTEMPTS = 3;

    private const PAUSE_KEY = 'access-cache-paused';

    private const PAUSE_SECONDS = 1;

    /** Markers outlive every entry written under an older marker. */
    private const MARKER_GRACE_SECONDS = 300;

    // @feature:rbac:start
    public function __construct(private readonly AccessPolicy $policy) {}
    // @feature:rbac:end

    /** Holds only what access checks need. Read the database for any other column. */
    public function user(string $id): ?User
    {
        $facts = $this->remember(
            'user',
            $id,
            $id,
            /** @return ?array<string, string> */
            static function () use ($id): ?array {
                $user = User::query()->find($id);

                return $user === null
                    ? null
                    : [
                        // @feature:rbac:start
                        'role_id' => $user->role_id,
                        // @feature:rbac:end
                        'email' => $user->email,
                    ];
            },
        );

        if ($facts === null) {
            return null;
        }

        return new User()->newFromBuilder([
            'id' => $id,
            // @feature:rbac:start
            'role_id' => $facts['role_id'] ?? '',
            // @feature:rbac:end
            'email' => $facts['email'] ?? '',
        ]);
    }

    public function clearUser(string $id): void
    {
        $this->clear('user', $id);
    }

    // @feature:rbac:start
    public function permits(User $user, string $permission): bool
    {
        $names = $this->remember(
            'role',
            $user->role_id,
            'all',
            /** @return list<string> */
            fn(): array => $this->policy->permissionNames($user),
        );

        return in_array($permission, $names ?? [], true);
    }

    /** Renaming or deleting one permission can affect any role, so all roles share a marker. */
    public function clearRoles(): void
    {
        $this->clear('role', 'all');
    }
    // @feature:rbac:end

    /**
     * @param  Closure(): ?array<array-key, string>  $load
     * @return ?array<array-key, string>
     */
    private function remember(
        string $kind,
        string $id,
        string $scope,
        Closure $load,
    ): ?array {
        if (!Settings::boolean('backend.cache') || $this->paused()) {
            return $load();
        }
        $markerKey = self::markerKey($kind, $scope);
        $valueKey = "access:v1:{$kind}:value:{$id}";
        try {
            $found = $this->store()->many([$markerKey, $valueKey]);
        } catch (Throwable $error) {
            // Never grant access from a failed read. Skip Redis briefly so an outage adds little delay.
            $this->pause($error);

            return $load();
        }
        $marker = is_string($found[$markerKey] ?? null)
            ? $found[$markerKey]
            : '';
        $cached = self::facts($found[$valueKey] ?? null, $marker);
        if ($cached !== null) {
            return $cached;
        }
        $value = $load();
        // Missing users are not cached: only a positive answer is worth repeating.
        if ($value === null) {
            return null;
        }
        $lifetime = self::lifetime();
        try {
            $this->store()->put(
                $valueKey,
                ['marker' => $marker, 'value' => $value],
                $lifetime - random_int(0, intdiv($lifetime, 10)),
            );
        } catch (Throwable $error) {
            $this->pause($error);
        }

        return $value;
    }

    /** Runs after the surrounding transaction commits. The change is saved by then, so it never throws. */
    private function clear(string $kind, string $scope): void
    {
        if (!Settings::boolean('backend.cache')) {
            return;
        }
        DB::afterCommit(function () use ($kind, $scope): void {
            for ($attempt = 1; $attempt <= self::CLEAR_ATTEMPTS; $attempt++) {
                try {
                    $this->store()->put(
                        self::markerKey($kind, $scope),
                        Str::random(32),
                        self::lifetime() + self::MARKER_GRACE_SECONDS,
                    );

                    return;
                } catch (Throwable $error) {
                    Log::error('access_cache_clear_failed', [
                        'attempt' => $attempt,
                        'staleForAtMostSeconds' => self::lifetime(),
                        'type' => $error::class,
                    ]);
                }
            }
        });
    }

    /** @return ?array<array-key, string> */
    private static function facts(mixed $entry, string $marker): ?array
    {
        if (!is_array($entry) || ($entry['marker'] ?? null) !== $marker) {
            return null;
        }
        $value = $entry['value'] ?? null;
        if (!is_array($value)) {
            return null;
        }
        $facts = [];
        foreach ($value as $key => $fact) {
            if (!is_string($fact)) {
                return null;
            }
            $facts[$key] = $fact;
        }

        return $facts;
    }

    private static function lifetime(): int
    {
        return Settings::integer('backend.accessCacheSeconds', 1, 300);
    }

    private static function markerKey(string $kind, string $scope): string
    {
        return "access:v1:{$kind}:marker:{$scope}";
    }

    private function store(): Repository
    {
        return Cache::store('access');
    }

    /** PHP workers share no memory, so the pause lives in the file store. */
    private function paused(): bool
    {
        return Cache::store('file')->get(self::PAUSE_KEY) === true;
    }

    private function pause(Throwable $error): void
    {
        Cache::store('file')->put(self::PAUSE_KEY, true, self::PAUSE_SECONDS);
        Log::warning('access_cache_unavailable', ['type' => $error::class]);
    }
}
