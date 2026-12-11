<?php

declare(strict_types=1);

namespace App\Modules\Users\Data;

final readonly class UpdateUser
{
    // prettier-ignore
    public function __construct(
        public ?string $email,
        // @feature:rbac:start
        public ?string $roleId,
        // @feature:rbac:end
    ) {}
}
