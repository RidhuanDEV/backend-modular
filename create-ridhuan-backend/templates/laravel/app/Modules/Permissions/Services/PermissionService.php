<?php

declare(strict_types=1);

namespace App\Modules\Permissions\Services;

// @feature:redis:start
use App\Infrastructure\Cache\AccessCache;
// @feature:redis:end
use App\Modules\Permissions\Models\Permission;
use App\Modules\Users\Models\User;
use App\Modules\Users\Policies\AccessPolicy;
// @feature:audit:start
use App\Support\Audit\Audit;
// @feature:audit:end
use App\Support\Http\ApiException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

final class PermissionService
{
    public function __construct(
        // @feature:redis:start
        private readonly AccessCache $access,
        // @feature:redis:end
        // @feature:audit:start
        private readonly Audit $audit,
        // @feature:audit:end
        private readonly AccessPolicy $policy,
    ) {}

    /** @return Collection<int, Permission> */
    public function list(): Collection
    {
        return Permission::query()->orderBy('name')->get();
    }

    public function get(string $id): Permission
    {
        return Permission::query()->find($id) ??
            throw new ApiException(404, 'Permission not found');
    }

    public function create(string $name, User $actor): Permission
    {
        AccessPolicy::notSystemName(
            AccessPolicy::SYSTEM_PERMISSIONS,
            'permission',
            $name,
        );

        return DB::transaction(function () use (
            // @feature:audit:start
            $actor,
            // @feature:audit:end
            $name,
        ): Permission {
            if (Permission::query()->where('name', $name)->exists()) {
                throw new ApiException(409, 'Permission exists');
            }
            $role = Permission::query()->create(['name' => $name]);
            $this->policy->grantToPermissionManagers($role);
            // @feature:audit:start
            $this->audit->write(
                'CREATE',
                'permission',
                $role->id,
                $actor->id,
                after: ['name' => $name],
            );
            // @feature:audit:end
            // @feature:redis:start
            $this->access->clearRoles();
            // @feature:redis:end

            return $role;
        });
    }

    public function update(string $id, ?string $name, User $actor): Permission
    {
        DB::transaction(function () use ($id, $name, $actor): void {
            $role =
                Permission::query()->whereKey($id)->lockForUpdate()->first() ??
                throw new ApiException(404, 'Permission not found');
            if ($name !== null && $name !== $role->name) {
                AccessPolicy::notSystemName(
                    AccessPolicy::SYSTEM_PERMISSIONS,
                    'permission',
                    $role->name,
                );
                AccessPolicy::notSystemName(
                    AccessPolicy::SYSTEM_PERMISSIONS,
                    'permission',
                    $name,
                );
            }
            $this->policy->within($actor, [$id]);
            // @feature:audit:start
            $before = ['name' => $role->name];
            // @feature:audit:end
            if ($name !== null) {
                if (
                    Permission::query()
                        ->where('name', $name)
                        ->where('id', '!=', $id)
                        ->exists()
                ) {
                    throw new ApiException(409, 'Permission exists');
                }
                $role->name = $name;
                $role->save();
            }
            // @feature:audit:start
            $this->audit->write(
                'UPDATE',
                'permission',
                $id,
                $actor->id,
                $before,
                ['name' => $role->name],
            );
            // @feature:audit:end
            // @feature:redis:start
            $this->access->clearRoles();
            // @feature:redis:end
        });

        return $this->get($id);
    }

    public function delete(string $id, User $actor): void
    {
        DB::transaction(function () use ($id, $actor): void {
            $role =
                Permission::query()->whereKey($id)->lockForUpdate()->first() ??
                throw new ApiException(404, 'Permission not found');
            AccessPolicy::notSystemName(
                AccessPolicy::SYSTEM_PERMISSIONS,
                'permission',
                $role->name,
            );
            $this->policy->within($actor, [$id]);
            $role->delete();
            // @feature:audit:start
            $this->audit->write('DELETE', 'permission', $id, $actor->id, [
                'name' => $role->name,
            ]);
            // @feature:audit:end
            // @feature:redis:start
            $this->access->clearRoles();
            // @feature:redis:end
        });
    }
}
