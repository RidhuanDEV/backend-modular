<?php

declare(strict_types=1);

namespace App\Http\Middleware;

// @feature:auth && redis:start
use App\Infrastructure\Cache\AccessCache;
// @feature:auth && redis:end
use App\Infrastructure\RateLimit\Quota;
// @feature:auth:start
use App\Modules\Auth\Services\JwtService;
use App\Modules\Users\Models\User;
// @feature:auth:end
// @feature:audit:start
use App\Support\Audit\Audit;
// @feature:audit:end
use App\Support\Config\Settings;
use App\Support\Endpoint\EndpointRegistry;
use App\Support\Http\ApiException;
use App\Support\Http\SecurityHeaders;
// @feature:otel:start
use App\Support\Observability\Telemetry;
// @feature:otel:end
use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
// @feature:redis:start
use Illuminate\Http\JsonResponse;
// @feature:redis:end
use Illuminate\Http\Request;
// @feature:redis:start
use Illuminate\Support\Facades\Cache;
// @feature:redis:end
// @feature:rbac:start
use Illuminate\Support\Facades\Gate;
// @feature:rbac:end
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class EndpointMiddleware
{
    // prettier-ignore
    public function __construct(
        private readonly EndpointRegistry $registry,
        private readonly Quota $quota,
        // @feature:auth:start
        private readonly JwtService $jwt,
        // @feature:auth:end
        // @feature:auth && redis:start
        private readonly AccessCache $access,
        // @feature:auth && redis:end
        // @feature:audit:start
        private readonly Audit $audit,
        // @feature:audit:end
        // @feature:otel:start
        private readonly Telemetry $telemetry,
        // @feature:otel:end
    ) {}

    /** @param Closure(Request): Response $next */
    public function handle(Request $request, Closure $next): Response
    {
        $name = $request->route()?->getName();
        if ($name === null) {
            throw new ApiException(404, 'Endpoint not found');
        }
        $definition = $this->registry->get($name);
        $supplied = $request->header('X-Request-ID');
        $requestId =
            is_string($supplied) &&
            preg_match('/^[A-Za-z0-9_-]{1,64}$/D', $supplied)
                ? $supplied
                : Str::uuid()->toString();
        $request->attributes->set('requestId', $requestId);
        // @feature:otel:start
        $scope = $this->telemetry->start($name);
        $request->attributes->set(
            'traceId',
            $scope?->span->getContext()->getTraceId(),
        );
        // @feature:otel:end
        Log::shareContext([
            'requestId' => $requestId,
            'operation' => $name,
            // @feature:otel:start
            ...$scope === null
                ? []
                : ['traceId' => $scope->span->getContext()->getTraceId()],
            // @feature:otel:end
        ]);
        // @feature:otel:start
        $started = microtime(true);
        // @feature:otel:end
        $status = 500;
        try {
            $limited = !in_array(
                $name,
                ['health.get', 'live.get', 'ready.get'],
                true,
            );
            if ($limited) {
                Settings::validate();
            }
            if (
                str_starts_with($name, 'docs.') &&
                !Settings::boolean('backend.docs')
            ) {
                throw new ApiException(404, 'Endpoint not found');
            }
            // Each request is charged once: anonymous callers per IP, authenticated callers per user.
            if ($limited && !$definition->authenticated) {
                $this->quota->take(
                    $definition->rate === 'auth' ? 'auth' : 'public',
                    $request->ip() ?? 'unknown',
                );
                // @feature:auth:start
                $email = $request->input('email');
                if ($name === 'auth.login' && is_string($email)) {
                    // Per-account limit: distributed guessing against one account is bounded too.
                    $this->quota->take(
                        'auth',
                        'account:' . mb_strtolower(trim($email)),
                    );
                }
                // @feature:auth:end
            }
            auth()->forgetGuards();
            $actorId = null;
            $actorKey = 'public';
            // @feature:auth:start
            if ($definition->authenticated) {
                $bearer = $request->bearerToken();
                if ($bearer === null) {
                    throw new ApiException(401, 'Authentication required');
                }
                $claims = $this->jwt->verify($bearer);
                $request->attributes->set('accessExpiry', $claims->expiresAt);
                // The signature is checked without a query, so floods are limited before the database.
                if ($limited) {
                    $this->quota->take($definition->rate, $claims->userId);
                }
                // @feature:redis:start
                $known = $definition->live
                    ? null
                    : $this->access->user($claims->userId);
                if ($known !== null) {
                    auth('api')->setUser($known);
                }
                // @feature:redis:end
                $candidate = auth('api')->user();
                if (!($candidate instanceof User)) {
                    throw new ApiException(401, 'Inactive user');
                }
                $actorId = $candidate->id;
                $actorKey = $candidate->id;
                // @feature:rbac:start
                if ($definition->permission !== null) {
                    Gate::forUser($candidate)->authorize('backend.permission', [
                        $definition->permission,
                        $definition->live,
                    ]);
                }
                // @feature:rbac:end
            }
            // @feature:auth:end
            // @feature:audit:start
            if (
                $definition->audit === 'optional' &&
                $definition->capability === 'read'
            ) {
                $this->audit->write(
                    'READ',
                    $definition->module,
                    null,
                    $actorId,
                );
            }
            // @feature:audit:end
            // @feature:redis:start
            $cacheable =
                $definition->cache === 'read' &&
                Settings::boolean('backend.cache');
            $generation = 0;
            if ($cacheable) {
                try {
                    $value = Cache::store('redis')->get(
                        'response-generation',
                        0,
                    );
                    $number =
                        is_int($value) || is_string($value)
                            ? filter_var($value, FILTER_VALIDATE_INT, [
                                'options' => ['min_range' => 0],
                            ])
                            : false;
                    if (!is_int($number)) {
                        throw new \RuntimeException('Invalid cache generation');
                    }
                    $generation = $number;
                } catch (Throwable) {
                    $cacheable = false;
                }
            }
            $key =
                'response:' .
                $generation .
                ':' .
                hash(
                    'sha256',
                    $name .
                        ':' .
                        $actorKey .
                        ':' .
                        $request->getPathInfo() .
                        ':' .
                        ($request->getQueryString() ?? ''),
                );
            if ($cacheable) {
                try {
                    $cached = Cache::store('redis')->get($key);
                    if (is_array($cached)) {
                        $response = response()->json($cached);
                        $response->headers->set('X-Request-ID', $requestId);
                        SecurityHeaders::apply($response, $name === 'docs.ui');
                        $status = 200;

                        return $response;
                    }
                } catch (Throwable $error) {
                    Log::warning('cache_read_failed', [
                        'type' => $error::class,
                    ]);
                }
            }
            // @feature:redis:end
            $response = $next($request);
            $status = $response->getStatusCode();
            // @feature:redis:start
            if (
                $cacheable &&
                $response instanceof JsonResponse &&
                $status === 200
            ) {
                try {
                    Cache::store('redis')->put(
                        $key,
                        $response->getData(true),
                        60,
                    );
                } catch (Throwable $error) {
                    Log::warning('cache_write_failed', [
                        'type' => $error::class,
                    ]);
                }
            }
            // Mutation invalidation increments a deployment generation instead of deleting unrelated keys.
            if (
                $definition->method !== 'GET' &&
                $status < 300 &&
                Settings::boolean('backend.cache')
            ) {
                try {
                    Cache::store('redis')->add('response-generation', 0);
                    Cache::store('redis')->increment('response-generation');
                } catch (Throwable $error) {
                    Log::warning('cache_invalidation_failed', [
                        'type' => $error::class,
                    ]);
                }
            }
            // @feature:redis:end
            $response->headers->set('X-Request-ID', $requestId);
            SecurityHeaders::apply($response, $name === 'docs.ui');

            return $response;
        } catch (Throwable $error) {
            $status = match (true) {
                $error instanceof ApiException => $error->status,
                $error instanceof ValidationException => 422,
                $error instanceof AuthorizationException => 403,
                $error instanceof ModelNotFoundException => 404,
                $error instanceof HttpExceptionInterface
                    => $error->getStatusCode(),
                default => 500,
            };
            throw $error;
        } finally {
            // @feature:otel:start
            $this->telemetry->finish(
                $scope,
                $name,
                $status,
                microtime(true) - $started,
            );
            // @feature:otel:end
            Log::flushSharedContext();
            auth()->forgetGuards();
        }
    }
}
