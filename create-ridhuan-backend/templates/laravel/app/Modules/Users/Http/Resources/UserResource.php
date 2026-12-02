<?php

declare(strict_types=1);

namespace App\Modules\Users\Http\Resources;

// @feature:rbac:start
use App\Modules\Permissions\Models\Permission;
// @feature:rbac:end
use App\Modules\Users\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @property User $resource */
final class UserResource extends JsonResource
{
    public function __construct(private readonly User $model)
    {
        parent::__construct($model);
    }

    // @feature:!rbac:start
    /** @return array{id:string,email:string,createdAt:string,updatedAt:string} */
    // @feature:!rbac:end
    // @feature:rbac:start
    /** @return array{id:string,email:string,roleId:string,createdAt:string,updatedAt:string,role:array{id:string,name:string,permissions:array<int,array{id:string,name:string}>}} */
    // @feature:rbac:end
    public function toArray(Request $request): array
    {
        $m = $this->model;
        // @feature:rbac:start
        $role = $m->role ?? throw new \LogicException('User role is required');
        // @feature:rbac:end

        return [
            'id' => $m->id,
            'email' => $m->email,
            // @feature:rbac:start
            'roleId' => $m->role_id,
            // @feature:rbac:end
            'createdAt' => $m->created_at->toIso8601ZuluString('microsecond'),
            'updatedAt' => $m->updated_at->toIso8601ZuluString('microsecond'),
            // @feature:rbac:start
            'role' => [
                'id' => $role->id,
                'name' => $role->name,
                'permissions' => $role->permissions
                    ->map(
                        fn(Permission $p): array => [
                            'id' => $p->id,
                            'name' => $p->name,
                        ],
                    )
                    ->all(),
            ],
            // @feature:rbac:end
        ];
    }

    // @feature:!rbac:start
    /**
     * @param  list<string>|null  $fields
     * @return array{id?:string,email?:string,createdAt?:string,updatedAt?:string}
     */
    // @feature:!rbac:end
    // @feature:rbac:start
    /**
     * @param  list<string>|null  $fields
     * @return array{id?:string,email?:string,roleId?:string,createdAt?:string,updatedAt?:string,role?:array{id:string,name:string,permissions:array<int,array{id:string,name:string}>}}
     */
    // @feature:rbac:end
    public function project(?array $fields): array
    {
        $values = $this->toArray(request());

        return $fields === null
            ? $values
            : array_intersect_key($values, array_flip($fields));
    }
}
