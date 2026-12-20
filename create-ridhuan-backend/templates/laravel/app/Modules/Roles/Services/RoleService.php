<?php

declare(strict_types=1);

namespace App\Modules\Roles\Services;

// @feature:redis:start
use App\Infrastructure\Cache\AccessCache;
// @feature:redis:end
use App\Modules\Permissions\Models\Permission;
use App\Modules\Roles\Models\Role;
use App\Modules\Users\Models\User;
use App\Modules\Users\Policies\AccessPolicy;
// @feature:audit:start
use App\Support\Audit\Audit;
// @feature:audit:end
use App\Support\Http\ApiException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

final class RoleService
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

    /** @return Collection<int, Role> */
    public function list(): Collection
    {
        return Role::query()->with('permissions')->orderBy('name')->get();
    }

    public function get(string $id): Role
    {
        return Role::query()->with('permissions')->find($id) ??
            throw new ApiException(404, 'Role not found');
    }

    public function create(string $name, User $actor): Role
    {
        AccessPolicy::notSystemName(AccessPolicy::SYSTEM_ROLES, 'role', $name);

        return DB::transaction(function () use (
            // @feature:audit:start
            $actor,
            // @feature:audit:end
            $name,
        ): Role {
            if (Role::query()->where('name', $name)->exists()) {
                throw new ApiException(409, 'Role exists');
            }
            $role = Role::query()->create(['name' => $name]);
            // @feature:audit:start
            $this->audit->write(
                'CREATE',
                'role',
                $role->id,
                $actor->id,
                after: ['name' => $name],
            );
            // @feature:audit:end

            return $role->load('permissions');
        });
    }

    public function update(string $id, ?string $name, User $actor): Role
    {
        DB::transaction(function () use ($id, $name, $actor): void {
            $role =
                Role::query()->whereKey($id)->lockForUpdate()->first() ??
                throw new ApiException(404, 'Role not found');
            if ($name !== null && $name !== $role->name) {
                AccessPolicy::notSystemName(
                    AccessPolicy::SYSTEM_ROLES,
                    'role',
                    $role->name,
                );
                AccessPolicy::notSystemName(
                    AccessPolicy::SYSTEM_ROLES,
                    'role',
                    $name,
                );
            }
            $this->policy->roleWithin($actor, $id);
            // @feature:audit:start
            $before = ['name' => $role->name];
            // @feature:audit:end
            if ($name !== null) {
                if (
                    Role::query()
                        ->where('name', $name)
                        ->where('id', '!=', $id)
                        ->exists()
                ) {
                    throw new ApiException(409, 'Role exists');
                }
                $role->name = $name;
                $role->save();
            }
            // @feature:audit:start
            $this->audit->write('UPDATE', 'role', $id, $actor->id, $before, [
                'name' => $role->name,
            ]);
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
                Role::query()->whereKey($id)->lockForUpdate()->first() ??
                throw new ApiException(404, 'Role not found');
            AccessPolicy::notSystemName(
                AccessPolicy::SYSTEM_ROLES,
                'role',
                $role->name,
            );
            $this->policy->roleWithin($actor, $id);
            if (User::withTrashed()->where('role_id', $id)->exists()) {
                throw new ApiException(409, 'Role still assigned');
            }
            $role->delete();
            // @feature:audit:start
            $this->audit->write('DELETE', 'role', $id, $actor->id, [
                'name' => $role->name,
            ]);
            // @feature:audit:end
            // @feature:redis:start
            $this->access->clearRoles();
            // @feature:redis:end
        });
    }

    /** @param list<string> $ids */
    public function assign(string $id, array $ids, User $actor): Role
    {
        DB::transaction(function () use ($id, $ids, $actor): void {
            $role =
                Role::query()->whereKey($id)->lockForUpdate()->first() ??
                throw new ApiException(404, 'Role not found');
            if (
                Permission::query()->whereIn('id', $ids)->count() !==
                count($ids)
            ) {
                throw new ApiException(404, 'Permission not found');
            }
            $this->policy->roleWithin($actor, $id);
            $this->policy->within($actor, $ids);
            $holders = $this->policy->guardSystemPermissionHolders();
            $role->permissions()->sync($ids);
            $holders();
            // @feature:audit:start
            $this->audit->write(
                'ASSIGN_PERMISSIONS',
                'role',
                $id,
                $actor->id,
                after: ['permissionIds' => $ids],
            );
            // @feature:audit:end
            // @feature:redis:start
            $this->access->clearRoles();
            // @feature:redis:end
        });

        return $this->get($id);
    }
}
