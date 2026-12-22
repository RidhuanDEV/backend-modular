<?php

declare(strict_types=1);

namespace App\Support\Observability;

use App\Support\Endpoint\EndpointDefinition;
use App\Support\Endpoint\EndpointRegistry;
use App\Support\Http\ErrorEnvelope;
use Dedoc\Scramble\Contracts\OperationTransformer;
use Dedoc\Scramble\Infer;
use Dedoc\Scramble\Infer\Scope\GlobalScope;
use Dedoc\Scramble\Infer\Services\ReferenceTypeResolver;
use Dedoc\Scramble\Support\Generator\Header;
use Dedoc\Scramble\Support\Generator\Operation;
use Dedoc\Scramble\Support\Generator\Parameter;
use Dedoc\Scramble\Support\Generator\Response;
use Dedoc\Scramble\Support\Generator\Schema;
use Dedoc\Scramble\Support\Generator\SecurityRequirement;
use Dedoc\Scramble\Support\Generator\Types\StringType;
use Dedoc\Scramble\Support\Generator\TypeTransformer;
use Dedoc\Scramble\Support\RouteInfo;
use Dedoc\Scramble\Support\Type\ArrayType as InferArrayType;
use Dedoc\Scramble\Support\Type\Reference\StaticMethodCallReferenceType;
use Dedoc\Scramble\Support\Type\StringType as InferStringType;
use Illuminate\Support\Str;

final class EndpointDocumentation implements OperationTransformer
{
    private const REFRESH_COOKIE_MODES =
        'Refresh token transport is set by REFRESH_TOKEN_TRANSPORT. ' .
        'body (default): the refresh token travels in JSON. ' .
        'cookie: login and refresh set it as an httpOnly cookie scoped to /api/auth and omit it from the response body; ' .
        'refresh and logout read the cookie when the body has no refreshToken, and then require the X-Requested-With header (send credentials: "include" cross-origin). ' .
        'A refreshToken in the body always takes precedence.';

    /** Generated modules are not listed. They get a summary from their action and name. */
    private const SUMMARIES = [
        'health.get' => 'Health check',
        'live.get' => 'Process liveness',
        'ready.get' => 'Dependency readiness',
        'docs.ui' => 'API documentation',
        'docs.spec' => 'OpenAPI specification',
        'docs.moduleSpec' => 'Module specification',
        'auth.register' => 'Register account',
        'auth.login' => 'Login',
        'auth.refresh' => 'Rotate refresh token',
        'auth.logout' => 'Revoke refresh family',
        'auth.me' => 'Current user',
        'user.list' => 'List users',
        'user.get' => 'Get user',
        'user.create' => 'Create user',
        'user.update' => 'Update user',
        'user.delete' => 'Delete user',
        'role.list' => 'List roles',
        'role.get' => 'Get role',
        'role.create' => 'Create role',
        'role.update' => 'Update role',
        'role.delete' => 'Delete role',
        'role.assignPermissions' => 'Assign permissions',
        'permission.list' => 'List permissions',
        'permission.get' => 'Get permission',
        'permission.create' => 'Create permission',
        'permission.update' => 'Update permission',
        'permission.delete' => 'Delete permission',
        'upload.create' => 'Upload file',
        'upload.get' => 'Get file metadata',
        'notification.create' => 'Create notification',
        'notification.list' => 'List own notifications',
        'notification.read' => 'Mark own notification read',
        'notification.stream' => 'Stream own notifications',
    ];

    public function __construct(
        private readonly TypeTransformer $transformer,
    ) {}

    public function handle(Operation $operation, RouteInfo $routeInfo): void
    {
        $name = $routeInfo->route->getName();
        if ($name === null) {
            throw new \LogicException('Unnamed endpoint');
        }
        $definition = app(EndpointRegistry::class)->get($name);
        $operation->setOperationId($name);
        $operation->setTags([$definition->module]);
        $operation->summary(
            self::SUMMARIES[$name] ??
                Str::headline($definition->action . ' ' . $definition->module),
        );
        $operation->security = $definition->authenticated
            ? [new SecurityRequirement(['bearerAuth' => []])]
            : [];
        $operation->setExtensionProperty('audit', $definition->audit);
        $operation->setExtensionProperty('permission', $definition->permission);
        $operation->setExtensionProperty('rate-group', $definition->rate);
        if (
            $definition->media === 'text/event-stream' ||
            $definition->media === 'text/html'
        ) {
            $response = new Response($definition->status);
            $response->setDescription($definition->media);
            $schema = new Schema();
            $schema->type = new StringType();
            $response->setContent($definition->media, $schema);
            $operation->responses = [$response];
        } elseif ($definition->status === 204) {
            $response = new Response(204);
            $response->setDescription('No content');
            $operation->responses = [$response];
        }
        // Inferred error responses are replaced by the envelope for each status below.
        $operation->responses = array_values(
            array_filter(
                $operation->responses ?? [],
                static fn($response): bool => !(
                    $response instanceof Response &&
                    is_int($response->code) &&
                    $response->code >= 400
                ),
            ),
        );
        app(Infer::class)->analyzeClass(ErrorEnvelope::class);
        foreach ($this->errorStatuses($definition, $operation) as $status) {
            $arguments = [new InferStringType()];
            if ($status === 422) {
                $arguments[] = new InferArrayType(
                    new InferArrayType(new InferStringType()),
                    new InferStringType(),
                );
            }
            $type = ReferenceTypeResolver::getInstance()->resolve(
                new GlobalScope(),
                new StaticMethodCallReferenceType(
                    ErrorEnvelope::class,
                    $status === 422 ? 'validationResponse' : 'make',
                    $arguments,
                ),
            );
            $errorSchema = new Schema();
            $errorSchema->type = $this->transformer->transform($type);
            $response = new Response($status);
            $response->setDescription('API error');
            $response->setContent('application/json', $errorSchema);
            $operation->addResponse($response);
        }
        if (
            in_array($name, ['auth.login', 'auth.refresh', 'auth.logout'], true)
        ) {
            $this->documentRefreshCookie(
                $operation,
                $name,
                $definition->status,
            );
        }
    }

    /**
     * Statuses the pipeline can produce: native validation (422), explicit 400s,
     * authentication and permissions, lookups, unique conflicts on writes, body limits,
     * rate limiting (probes are exempt), dependency outages and the 500 handler.
     *
     * @return list<int>
     */
    private function errorStatuses(
        EndpointDefinition $definition,
        Operation $operation,
    ): array {
        $name = $definition->id->value;
        $write = $definition->method !== 'GET';
        $input =
            $operation->requestBodyObject !== null ||
            $operation->parameters !== [];
        $probe = in_array($name, ['health.get', 'live.get', 'ready.get'], true);
        $statuses = [500];
        // @feature:auth || notifications:start
        if (
            in_array(
                $name,
                [
                    // @feature:auth:start
                    'auth.refresh',
                    'auth.logout',
                    // @feature:auth:end
                    // @feature:notifications:start
                    'notification.list',
                    'notification.stream',
                    // @feature:notifications:end
                ],
                true,
            )
        ) {
            $statuses[] = 400;
        }
        // @feature:auth || notifications:end
        if (
            $definition->authenticated ||
            in_array(
                $name,
                [
                    // @feature:auth:start
                    'auth.login',
                    'auth.refresh',
                    // @feature:auth:end
                ],
                true,
            )
        ) {
            $statuses[] = 401;
        }
        if (
            $definition->permission !== null ||
            in_array(
                $name,
                [
                    // @feature:auth:start
                    'auth.refresh',
                    'auth.logout',
                    // @feature:auth:end
                ],
                true,
            )
        ) {
            $statuses[] = 403;
        }
        if (
            str_contains($definition->path, '{') ||
            str_starts_with($name, 'docs.') ||
            ($definition->module === 'notification' &&
                $definition->method === 'POST')
        ) {
            $statuses[] = 404;
        }
        if ($write) {
            $statuses[] = 409;
        }
        if ($operation->requestBodyObject !== null) {
            $statuses[] = 413;
        }
        if ($input || $write) {
            $statuses[] = 422;
        }
        if (!$probe) {
            $statuses[] = 429;
        }
        if (
            $name === 'ready.get' ||
            (!$probe && !str_starts_with($name, 'docs.'))
        ) {
            $statuses[] = 503;
        }
        sort($statuses);

        return $statuses;
    }

    /** Documents both refresh token transports on the endpoints that issue or consume it. */
    private function documentRefreshCookie(
        Operation $operation,
        string $name,
        int $status,
    ): void {
        $operation->description(self::REFRESH_COOKIE_MODES);
        $text = new Schema();
        $text->type = new StringType();
        foreach ($operation->responses ?? [] as $response) {
            if ($response instanceof Response && $response->code === $status) {
                $response->addHeader(
                    'Set-Cookie',
                    new Header(
                        description: $name === 'auth.logout'
                            ? 'Cookie mode only: clears the refresh cookie'
                            : 'Cookie mode only: httpOnly refresh token cookie (Path=/api/auth)',
                        schema: $text,
                    ),
                );
            }
        }
        if ($name === 'auth.login') {
            return;
        }
        $header = Parameter::make('X-Requested-With', 'header');
        $header->required = false;
        $header->description =
            'Required (any value) when the refresh token comes from the cookie';
        $header->setSchema($text);
        $operation->addParameters([$header]);
    }
}
