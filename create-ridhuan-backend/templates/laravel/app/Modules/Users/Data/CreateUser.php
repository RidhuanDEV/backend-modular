<?php

declare(strict_types=1);

namespace App\Modules\Users\Data;

final readonly class CreateUser
{
    // prettier-ignore
    public function __construct(
        public string $email,
        #[\SensitiveParameter] public string $password,
        // @feature:rbac:start
        public string $roleId,
        // @feature:rbac:end
    ) {}
}
