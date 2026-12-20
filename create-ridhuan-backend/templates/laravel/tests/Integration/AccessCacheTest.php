<?php

declare(strict_types=1);

namespace Tests\Integration;

use App\Infrastructure\Cache\AccessCache;
use App\Modules\Auth\Services\JwtService;
use App\Modules\Permissions\Models\Permission;
use App\Modules\Roles\Models\Role;
use App\Modules\Users\Models\User;
use App\Support\Endpoint\EndpointRegistry;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;

final class AccessCacheTest extends DatabaseCase
{
    protected function setUp(): void
    {
        $host = getenv('TEST_REDIS_HOST');
        if (!is_string($host) || $host === '') {
            self::markTestSkipped('Real Redis required');
        }
        parent::setUp();
        $this->useRedis($host, 6379);
    }

    private function useRedis(string $host, int $port): void
    {
        config([
            'backend.cache' => true,
            'database.redis.access.host' => $host,
            'database.redis.access.port' => $port,
            'cache.prefix' => 'access-test-' . Str::random(8) . ':',
        ]);
        app()->forgetInstance('redis');
        Cache::clearResolvedInstances();
        app()->forgetInstance('cache');
        Cache::store('file')->flush();
    }

    private function member(string $permission): User
    {
        $role = Role::query()->create(['name' => 'access-' . Str::random(6)]);
        $this->assign($role, $permission);

        return User::query()->create([
            'email' => Str::lower(Str::random(8)) . '@example.test',
            'password' => 'unused',
            'role_id' => $role->id,
        ]);
    }

    private function assign(Role $role, string $permission): void
    {
        $this->postJson(
            "/api/roles/{$role->id}/permissions",
            [
                'permissionIds' => [
                    Permission::query()
                        ->where('name', $permission)
                        ->firstOrFail()->id,
                ],
            ],
            $this->headers(),
        )->assertOk();
    }

    public function test_endpoints_that_change_access_read_the_database(): void
    {
        foreach (app(EndpointRegistry::class)->all() as $definition) {
            $changes =
                $definition->method !== 'GET' &&
                in_array(
                    $definition->module,
                    ['user', 'role', 'permission'],
                    true,
                );
            self::assertSame(
                $changes,
                $definition->live,
                $definition->id->value,
            );
        }
    }

    public function test_changes_apply_to_the_next_request(): void
    {
        $member = $this->member('manage_roles');
        $headers = $this->headers(app(JwtService::class)->sign($member));
        $role = Role::query()->findOrFail($member->role_id);
        $this->getJson('/api/roles', $headers)->assertOk();
        $this->assign($role, 'manage_permissions');
        $this->getJson('/api/roles', $headers)->assertForbidden();
        $this->assign($role, 'manage_roles');
        $this->getJson('/api/roles', $headers)->assertOk();

        // A change behind the API shows that reads are cached and live ones are not.
        DB::table('role_permissions')->where('role_id', $role->id)->delete();
        $this->getJson('/api/roles', $headers)->assertOk();
        $this->postJson(
            '/api/roles',
            ['name' => 'denied'],
            $headers,
        )->assertForbidden();
        $this->getJson('/api/auth/me', $headers)
            ->assertOk()
            ->assertJsonPath('data.permissions', []);

        $this->deleteJson(
            "/api/users/{$member->id}",
            [],
            $this->headers(),
        )->assertSuccessful();
        $this->getJson('/api/roles', $headers)->assertUnauthorized();
    }

    public function test_an_old_read_cannot_restore_access(): void
    {
        $member = $this->member('manage_roles');
        $cache = app(AccessCache::class);
        $email = $member->email;
        $changed = false;
        Event::listen('eloquent.retrieved: ' . User::class, function () use (
            $cache,
            $member,
            &$changed,
        ): void {
            if ($changed) {
                return;
            }
            // Another administrator commits while this request still holds the old row.
            $changed = true;
            DB::table('users')
                ->where('id', $member->id)
                ->update(['email' => 'changed@example.test']);
            $cache->clearUser($member->id);
        });
        self::assertSame($email, $cache->user($member->id)?->email);
        self::assertSame(
            'changed@example.test',
            $cache->user($member->id)->email,
        );
    }

    public function test_an_outage_reads_the_database(): void
    {
        $member = $this->member('manage_roles');
        $this->useRedis('127.0.0.1', 1);
        $cache = app(AccessCache::class);
        self::assertTrue($cache->permits($member, 'manage_roles'));
        DB::table('role_permissions')
            ->where('role_id', $member->role_id)
            ->delete();
        self::assertFalse($cache->permits($member, 'manage_roles'));
        $cache->clearRoles();
    }
}
