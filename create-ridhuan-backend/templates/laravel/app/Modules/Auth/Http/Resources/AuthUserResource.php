<?php

declare(strict_types=1);

namespace App\Modules\Auth\Http\Resources;

use App\Modules\Users\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @property User $resource */
final class AuthUserResource extends JsonResource
{
    public function __construct(private readonly User $model)
    {
        parent::__construct($model);
    }

    // @feature:!rbac:start
    /** @return array{id:string,email:string,createdAt:string,updatedAt:string} */
    // @feature:!rbac:end
    // @feature:rbac:start
    /** @return array{id:string,email:string,roleId:string,createdAt:string,updatedAt:string} */
    // @feature:rbac:end
    public function toArray(Request $request): array
    {
        $m = $this->model;

        return [
            'id' => $m->id,
            'email' => $m->email,
            // @feature:rbac:start
            'roleId' => $m->role_id,
            // @feature:rbac:end
            'createdAt' => $m->created_at->toIso8601ZuluString('microsecond'),
            'updatedAt' => $m->updated_at->toIso8601ZuluString('microsecond'),
        ];
    }
}
