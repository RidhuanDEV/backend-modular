<?php

declare(strict_types=1);

namespace App\Modules\Users\Http\Requests;

use App\Modules\Users\Data\UserQuery;
use App\Support\Http\BackendRequest;
use App\Support\Http\Input;

final class ListUsersRequest extends BackendRequest
{
    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [
            /** @default 1 */
            'page' => ['sometimes', 'filled', 'integer', 'min:1'],
            /** @default 10 */
            'limit' => ['sometimes', 'filled', 'integer', 'min:1', 'max:100'],
            'search' => ['sometimes', 'string', 'max:255'],
            /** @default createdAt */
            'sortBy' => ['sometimes', 'filled', 'in:email,createdAt,updatedAt'],
            /** @default desc */
            'orderBy' => ['sometimes', 'filled', 'in:asc,desc'],
            // Unknown projection fields are a client error, not a silently empty object.
            'fields' => [
                'sometimes',
                'filled',
                'string',
                'max:255',
                'regex:/^\s*(id|email|roleId|createdAt|updatedAt|role)\s*(,\s*(id|email|roleId|createdAt|updatedAt|role)\s*)*$/D',
            ],
        ];
    }

    public function dto(): UserQuery
    {
        $v = $this->validated();
        $page = filter_var($v['page'] ?? 1, FILTER_VALIDATE_INT);
        $limit = filter_var($v['limit'] ?? 10, FILTER_VALIDATE_INT);
        if (!is_int($page) || !is_int($limit)) {
            throw new \LogicException('Validated pagination');
        }

        return new UserQuery(
            $page,
            $limit,
            Input::optionalString($v, 'search'),
            Input::optionalString($v, 'sortBy') ?? 'createdAt',
            Input::optionalString($v, 'orderBy') ?? 'desc',
            Input::optionalString($v, 'fields'),
        );
    }
}
