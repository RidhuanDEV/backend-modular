<?php

declare(strict_types=1);

namespace App\Modules\Users\Http\Requests;

use App\Modules\Users\Data\UpdateUser;
use App\Support\Http\BackendRequest;
use App\Support\Http\Input;

final class UpdateUserRequest extends BackendRequest
{
    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [
            'email' => ['sometimes', 'filled', 'string', 'email', 'max:255'],
            // @feature:rbac:start
            'roleId' => ['sometimes', 'filled', 'uuid'],
            // @feature:rbac:end
        ];
    }

    public function dto(): UpdateUser
    {
        $v = $this->validated();

        return new UpdateUser(
            Input::optionalString($v, 'email'),
            // @feature:rbac:start
            Input::optionalString($v, 'roleId'),
            // @feature:rbac:end
        );
    }
}
