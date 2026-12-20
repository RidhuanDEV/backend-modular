<?php

declare(strict_types=1);

namespace App\Modules\Auth\Http;

use App\Modules\Auth\Http\Requests\LoginRequest;
use App\Modules\Auth\Http\Requests\RefreshRequest;
use App\Modules\Auth\Http\Requests\RegisterRequest;
use App\Modules\Auth\Http\Resources\AuthUserResource;
use App\Modules\Auth\Http\Resources\CurrentUserResource;
use App\Modules\Auth\Services\Actor;
use App\Modules\Auth\Services\AuthService;
// @feature:rbac:start
use App\Modules\Users\Policies\AccessPolicy;
// @feature:rbac:end
use App\Support\Http\Api;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\Response;

final class AuthController
{
    public function __construct(
        private readonly AuthService $service,
        // @feature:rbac:start
        private readonly AccessPolicy $policy,
        // @feature:rbac:end
        private readonly Actor $actor,
    ) {}

    public function register(RegisterRequest $request): JsonResponse
    {
        return Api::resource(
            new AuthUserResource($this->service->register($request->dto())),
            201,
        );
    }

    public function login(LoginRequest $request): JsonResponse
    {
        $v = $this->service->login($request->dto());
        $response = Api::data(RefreshCookie::body($v));
        RefreshCookie::issue($response, $v);

        return $response;
    }

    public function refresh(RefreshRequest $request): JsonResponse
    {
        $v = $this->service->refresh(
            RefreshCookie::token($request, $request->token()),
        );
        $response = Api::data(RefreshCookie::body($v));
        RefreshCookie::issue($response, $v);

        return $response;
    }

    public function logout(RefreshRequest $request): Response
    {
        $this->service->logout(
            RefreshCookie::token($request, $request->token()),
        );

        return RefreshCookie::clear(response()->noContent());
    }

    public function me(): JsonResponse
    {
        $user = $this->actor->fresh();

        return Api::resource(
            new CurrentUserResource(
                // @feature:rbac:start
                $this->policy->permissionNames($user),
                // @feature:rbac:end
                $user,
            ),
        );
    }
}
