<?php

declare(strict_types=1);

namespace App\Support\Http;

use Symfony\Component\HttpFoundation\Response;

final class SecurityHeaders
{
    public const API_CSP = "default-src 'none'; frame-ancestors 'none'";

    public const DOCS_CSP = "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:; connect-src 'self'; font-src 'self' data: https://cdn.jsdelivr.net; frame-ancestors 'none'";

    public static function apply(Response $response, bool $isDocs = false): void
    {
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'no-referrer');
        $response->headers->set(
            'Permissions-Policy',
            'geolocation=(), microphone=(), camera=()',
        );
        $response->headers->set(
            'Content-Security-Policy',
            $isDocs ? self::DOCS_CSP : self::API_CSP,
        );
        if (app()->environment('production')) {
            $response->headers->set(
                'Strict-Transport-Security',
                'max-age=31536000; includeSubDomains',
            );
        }
    }
}
