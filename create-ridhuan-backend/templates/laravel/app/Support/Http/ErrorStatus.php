<?php

declare(strict_types=1);

namespace App\Support\Http;

use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Database\LostConnectionDetector;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/** The one place that decides which status an exception becomes. */
final class ErrorStatus
{
    public static function of(Throwable $error): int
    {
        return match (true) {
            $error instanceof ApiException => $error->status,
            $error instanceof ValidationException => 422,
            $error instanceof AuthorizationException => 403,
            $error instanceof ModelNotFoundException => 404,
            $error instanceof UniqueConstraintViolationException => 409,
            $error instanceof HttpExceptionInterface => $error->getStatusCode(),
            self::databaseOutage($error) => 503,
            default => 500,
        };
    }

    /** The database is down, restarting or out of connections. Retrying later can help. */
    private static function databaseOutage(Throwable $error): bool
    {
        // QueryException extends PDOException.
        if (!($error instanceof \PDOException)) {
            return false;
        }
        $state = (string) $error->getCode();
        if (
            str_starts_with($state, '08') ||
            str_starts_with($state, '57P') ||
            $state === '53300' ||
            // PDO reports MySQL connection failures by driver number.
            in_array($state, ['1040', '1053', '2002', '2006', '2013'], true)
        ) {
            return true;
        }

        return app(LostConnectionDetector::class)->causedByLostConnection(
            $error,
        );
    }
}
