<?php

declare(strict_types=1);

use App\Http\Middleware\ConfiguredProxies;
use App\Http\Middleware\EndpointMiddleware;
use App\Support\Http\ErrorEnvelope;
use App\Support\Http\ErrorStatus;
use App\Support\Http\SecurityHeaders;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

$application = Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__ . '/../routes/web.php',
        commands: __DIR__ . '/../routes/console.php',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->group('web', [EndpointMiddleware::class]);
        $middleware->remove(ConvertEmptyStringsToNull::class);
        $middleware->replace(TrustProxies::class, ConfiguredProxies::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->report(function (Throwable $error): bool {
            try {
                $request = app()->bound('request') ? app('request') : null;
                $requestId =
                    $request instanceof Request
                        ? $request->attributes->get('requestId')
                        : null;
                $traceId =
                    $request instanceof Request
                        ? $request->attributes->get('traceId')
                        : null;
                Log::error('request_failed', [
                    'type' => $error::class,
                    'exception' => $error,
                    ...is_string($requestId) ? ['requestId' => $requestId] : [],
                    ...is_string($traceId) ? ['traceId' => $traceId] : [],
                ]);
            } catch (Throwable) {
                try {
                    error_log('request_failed (structured logger unavailable)');
                } catch (Throwable) {
                    // The reporting path must preserve the original error.
                }
            }

            return false;
        });
        $exceptions->shouldRenderJsonWhen(
            fn(Request $request, Throwable $error): bool => true,
        );
        $exceptions->render(function (
            Throwable $error,
            Request $request,
        ): JsonResponse {
            $status = ErrorStatus::of($error);
            $payload =
                $error instanceof ValidationException
                    ? ErrorEnvelope::validationResponse(
                        $error->getMessage(),
                        ErrorEnvelope::validation($error),
                    )
                    : ErrorEnvelope::make(
                        match (true) {
                            $status === 503 => 'Service unavailable',
                            $status >= 500 => 'Internal server error',
                            $error instanceof UniqueConstraintViolationException
                                => 'Resource already exists',
                            $error instanceof ModelNotFoundException
                                => 'Resource not found',
                            default => $error->getMessage(),
                        },
                    );
            $response = response()->json($payload, $status);
            // Unknown routes fail before the middleware assigns an ID.
            $id = $request->attributes->get('requestId');
            $response->headers->set(
                'X-Request-ID',
                is_string($id) ? $id : Str::uuid()->toString(),
            );
            if ($status === 401) {
                // RFC 9110 requires a challenge on every 401.
                $response->headers->set('WWW-Authenticate', 'Bearer');
            }
            if ($status === 429) {
                $response->headers->set('Retry-After', '60');
            }
            SecurityHeaders::apply($response);

            return $response;
        });
    })
    ->create();

if (PHP_OS_FAMILY === 'Windows') {
    foreach (range('A', 'Z') as $drive) {
        $application->addAbsoluteCachePathPrefix($drive . ':/');
        $application->addAbsoluteCachePathPrefix($drive . ':\\');
        $application->addAbsoluteCachePathPrefix(strtolower($drive) . ':/');
        $application->addAbsoluteCachePathPrefix(strtolower($drive) . ':\\');
    }
}

return $application;
