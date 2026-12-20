<?php

declare(strict_types=1);

namespace App\Modules\Users\Services;

// @feature:redis:start
use App\Infrastructure\Cache\AccessCache;
// @feature:redis:end
// @feature:auth:start
use App\Modules\Auth\Models\RefreshFamily;
// @feature:auth:end
use App\Modules\Users\Data\CreateUser;
use App\Modules\Users\Data\UpdateUser;
use App\Modules\Users\Data\UserQuery;
use App\Modules\Users\Models\User;
// @feature:rbac:start
use App\Modules\Users\Policies\AccessPolicy;
// @feature:rbac:end
// @feature:audit:start
use App\Support\Audit\Audit;
// @feature:audit:end
use App\Support\Http\ApiException;
use App\Support\Time\Clock;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

final class UserService
{
    public function __construct(
        // @feature:redis:start
        private readonly AccessCache $access,
        // @feature:redis:end
        // @feature:rbac:start
        private readonly AccessPolicy $policy,
        // @feature:rbac:end
        // @feature:audit:start
        private readonly Audit $audit,
        // @feature:audit:end
        private readonly Clock $clock,
    ) {}

    /** @return LengthAwarePaginator<int, User> */
    public function list(UserQuery $query): LengthAwarePaginator
    {
        $builder = User::query();
        // @feature:rbac:start
        $builder = $builder->with('role.permissions');
        // @feature:rbac:end
        if ($query->search !== null) {
            // Escape LIKE wildcards so the search matches literally.
            $builder->where(
                'email',
                'like',
                '%' . addcslashes($query->search, '%_\\') . '%',
            );
        }
        $sort = match ($query->sortBy) {
            'email' => 'email',
            'updatedAt' => 'updated_at',
            default => 'created_at',
        };

        $direction = match ($query->orderBy) {
            'asc' => 'asc',
            'desc' => 'desc',
            default => throw new \InvalidArgumentException(
                'Invalid sort direction',
            ),
        };

        return $builder
            ->orderBy($sort, $direction)
            ->orderBy('id')
            ->paginate($query->limit, ['*'], 'page', $query->page);
    }

    public function get(string $id): User
    {
        $query = User::query();
        // @feature:rbac:start
        $query = $query->with('role.permissions');
        // @feature:rbac:end

        return $query->find($id) ??
            throw new ApiException(404, 'User not found');
    }

    public function create(CreateUser $data, User $actor): User
    {
        $hash = Hash::make($data->password);
        $id = DB::transaction(function () use (
            $data,
            // @feature:rbac || audit:start
            $actor,
            // @feature:rbac || audit:end
            $hash,
        ): string {
            // @feature:rbac:start
            $this->policy->roleWithin($actor, $data->roleId);
            // @feature:rbac:end
            if (User::withTrashed()->where('email', $data->email)->exists()) {
                throw new ApiException(409, 'Email already registered');
            }
            $user = User::query()->create([
                'email' => $data->email,
                'password' => $hash,
                // @feature:rbac:start
                'role_id' => $data->roleId,
                // @feature:rbac:end
            ]);
            // @feature:audit:start
            $this->audit->write(
                'CREATE',
                'user',
                $user->id,
                $actor->id,
                after: [
                    'id' => $user->id,
                    // @feature:rbac:start
                    'roleId' => $user->role_id,
                    // @feature:rbac:end
                ],
            );
            // @feature:audit:end

            return $user->id;
        });

        return $this->get($id);
    }

    public function update(string $id, UpdateUser $data, User $actor): User
    {
        DB::transaction(function () use (
            // @feature:rbac || audit:start
            $actor,
            // @feature:rbac || audit:end
            $id,
            $data,
        ): void {
            $user =
                User::query()->whereKey($id)->lockForUpdate()->first() ??
                throw new ApiException(404, 'User not found');
            // @feature:rbac:start
            $this->policy->roleWithin($actor, $user->role_id);
            if ($data->roleId !== null) {
                $this->policy->roleWithin($actor, $data->roleId);
            }
            // @feature:rbac:end
            // @feature:audit:start
            $before = [
                'email' => $user->email,
                // @feature:rbac:start
                'roleId' => $user->role_id,
                // @feature:rbac:end
            ];
            // @feature:audit:end
            if ($data->email !== null) {
                if (
                    User::withTrashed()
                        ->where('email', $data->email)
                        ->where('id', '!=', $id)
                        ->exists()
                ) {
                    throw new ApiException(409, 'Email already registered');
                }
                $user->email = $data->email;
            }
            // @feature:rbac:start
            $roleChanged =
                $data->roleId !== null && $data->roleId !== $user->role_id;
            $holders = $roleChanged
                ? $this->policy->guardSystemPermissionHolders()
                : null;
            if ($roleChanged) {
                $user->role_id = $data->roleId;
            }
            // @feature:rbac:end
            $user->save();
            // @feature:rbac:start
            if ($holders !== null) {
                $holders();
                $this->policy->revokeSessions($id);
            }
            // @feature:rbac:end
            // @feature:audit:start
            $this->audit->write('UPDATE', 'user', $id, $actor->id, $before, [
                'email' => $user->email,
                // @feature:rbac:start
                'roleId' => $user->role_id,
                // @feature:rbac:end
            ]);
            // @feature:audit:end
            // @feature:redis:start
            $this->access->clearUser($id);
            // @feature:redis:end
        });

        return $this->get($id);
    }

    public function delete(string $id, User $actor): void
    {
        DB::transaction(function () use ($id, $actor): void {
            $user =
                User::query()->whereKey($id)->lockForUpdate()->first() ??
                throw new ApiException(404, 'User not found');
            // @feature:rbac:start
            $this->policy->roleWithin($actor, $user->role_id);
            // @feature:rbac:end
            if ($id === $actor->id) {
                throw new ApiException(403, 'Cannot delete yourself');
            }
            // @feature:rbac:start
            $holders = $this->policy->guardSystemPermissionHolders();
            // @feature:rbac:end
            $user->delete();
            // @feature:rbac:start
            $holders();
            // @feature:rbac:end
            RefreshFamily::query()
                ->where('user_id', $id)
                ->whereNull('revoked_at')
                ->update(['revoked_at' => $this->clock->now()]);
            // @feature:audit:start
            $this->audit->write('DELETE', 'user', $id, $actor->id, [
                'email' => $user->email,
                // @feature:rbac:start
                'roleId' => $user->role_id,
                // @feature:rbac:end
            ]);
            // @feature:audit:end
            // @feature:redis:start
            $this->access->clearUser($id);
            // @feature:redis:end
        });
    }
}
