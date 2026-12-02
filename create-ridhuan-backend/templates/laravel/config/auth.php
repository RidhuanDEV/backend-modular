<?php

declare(strict_types=1);
// @feature:auth:start
use App\Modules\Users\Models\User;
// @feature:auth:end

return [
    'defaults' => ['guard' => 'api'],
    'guards' => [
        // @feature:auth:start
        'api' => ['driver' => 'backend-jwt', 'provider' => 'users'],
        // @feature:auth:end
    ],
    'providers' => [
        // @feature:auth:start
        'users' => ['driver' => 'eloquent', 'model' => User::class],
        // @feature:auth:end
    ],
];
