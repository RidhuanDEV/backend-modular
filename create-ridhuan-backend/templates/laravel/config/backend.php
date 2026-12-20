<?php

declare(strict_types=1);

return [
    'provider' => env('DB_PROVIDER', 'postgresql'),
    'instances' => env('APP_INSTANCE_COUNT', '1'),
    'jwt' => [
        'secret' => env('JWT_SECRET', ''),
        'issuer' => env('JWT_ISSUER', 'modular-laravel'),
        'audience' => env('JWT_AUDIENCE', 'modular-laravel'),
    ],
    'policies' => env('ENDPOINT_POLICIES_JSON', '{}'),
    'cors' => env(
        'CORS_ORIGINS',
        env('APP_ENV') === 'production'
            ? ''
            : 'http://localhost:5173,http://localhost:3000',
    ),
    'proxy' => env('TRUST_PROXY', ''),
    // API docs reveal every route and schema; off in production unless explicitly enabled.
    'docs' => env('DOCS_ENABLED', env('APP_ENV') !== 'production'),
    'refresh' => [
        'idle' => env('REFRESH_TOKEN_IDLE_DAYS', '30'),
        'absolute' => env('REFRESH_TOKEN_ABSOLUTE_DAYS', '90'),
        // body (default) returns the refresh token in JSON; cookie keeps it in an httpOnly cookie.
        'transport' => env('REFRESH_TOKEN_TRANSPORT', 'body'),
        'name' => env('REFRESH_COOKIE_NAME', 'refresh_token'),
        // lax/strict for same-site frontends (including sibling subdomains); none for cross-site.
        'samesite' => env('REFRESH_COOKIE_SAMESITE', 'lax'),
        'domain' => env('REFRESH_COOKIE_DOMAIN', ''),
        'secure' => env('REFRESH_COOKIE_SECURE', true),
    ],
    'namespace' => env('REDIS_NAMESPACE', 'modular-laravel'),
    'rate' => [
        'store' => env('RATE_LIMIT_STORE', 'file'),
        'auth' => [
            'max' => env('RATE_LIMIT_AUTH_MAX', '20'),
            'seconds' => env('RATE_LIMIT_AUTH_WINDOW_SECONDS', '60'),
        ],
        'public' => [
            'max' => env('RATE_LIMIT_PUBLIC_MAX', '120'),
            'seconds' => env('RATE_LIMIT_PUBLIC_WINDOW_SECONDS', '60'),
        ],
        'internal' => [
            'max' => env('RATE_LIMIT_INTERNAL_MAX', '240'),
            'seconds' => env('RATE_LIMIT_INTERNAL_WINDOW_SECONDS', '60'),
        ],
    ],
    'cache' => env('CACHE_ENABLED', false),
    'accessCacheSeconds' => env('ACCESS_CACHE_TTL_SECONDS', '60'),
    'upload' => [
        'disk' => env('UPLOAD_STORAGE', 'local'),
        'max' => env('UPLOAD_MAX_BYTES', '10485760'),
        'mime' => env(
            'UPLOAD_ALLOWED_MIME',
            'image/png,image/jpeg,application/pdf',
        ),
    ],
    'smtp' => env('SMTP_ENABLED', false),
    'smtpSecure' => env('SMTP_SECURE', false),
    'mail' => [
        'sink' => env('MAIL_SINK_ADDRESS', ''),
        'allowedDomains' => env(
            'MAIL_ALLOWED_DOMAINS',
            'example.com,example.org,example.net,localhost,local.test',
        ),
    ],
    'worker' => [
        'concurrency' => env('WORKER_CONCURRENCY', '2'),
        'lease' => env('WORKER_LEASE_SECONDS', '60'),
        'renew' => env('WORKER_RENEW_SECONDS', '20'),
        'timeout' => env('WORKER_CHILD_TIMEOUT_SECONDS', '120'),
        'attempts' => env('WORKER_MAX_ATTEMPTS', '5'),
    ],
    'sse' => [
        'connections' => env('SSE_MAX_CONNECTIONS_PER_INSTANCE', '4'),
        'perUser' => env('SSE_MAX_CONNECTIONS_PER_USER', '2'),
        'seconds' => env('SSE_LIFETIME_SECONDS', '840'),
        'poll' => env('SSE_POLL_SECONDS', '3'),
    ],
    'fpm' => ['children' => env('FPM_MAX_CHILDREN', '8')],
    'cleanup' => [
        'batch' => env('CLEANUP_BATCH_SIZE', '500'),
        'days' => env('CLEANUP_RETENTION_DAYS', '30'),
        'audit' => env('CLEANUP_AUDIT_ENABLED', false),
        'auditDays' => env('CLEANUP_AUDIT_DAYS', '365'),
        'uploadHours' => env('UPLOAD_ORPHAN_GRACE_HOURS', '24'),
    ],
    'otel' => [
        'enabled' => env('OTEL_ENABLED', false),
        'endpoint' => env(
            'OTEL_EXPORTER_OTLP_ENDPOINT',
            'http://127.0.0.1:4318',
        ),
        'service' => env('OTEL_SERVICE_NAME', 'modular-laravel'),
    ],
    'seed' => [
        'email' => env('ADMIN_EMAIL', 'admin@example.com'),
        'password' => env('ADMIN_PASSWORD', ''),
    ],
];
