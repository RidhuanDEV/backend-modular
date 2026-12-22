<?php

declare(strict_types=1);

namespace Tests\Unit;

// @feature:auth:start
// @feature:redis:start
use App\Http\Middleware\EndpointMiddleware;
// @feature:redis:end
// @feature:auth:end
// @feature:notifications:start
use App\Infrastructure\RateLimit\StreamSlots;
// @feature:notifications:end
// @feature:auth:start
use App\Modules\Auth\Data\Tokens;
use App\Modules\Auth\Http\RefreshCookie;
use App\Modules\Auth\Services\JwtService;
use App\Modules\Users\Models\User;
// @feature:auth:end
use App\Support\Config\Settings;
use App\Support\Endpoint\EndpointRegistry;
use App\Support\Http\ApiException;
use App\Support\Http\SecurityHeaders;
use App\Support\Observability\RedactSensitiveProcessor;
// @feature:auth:start
use App\Support\Time\Clock;
// @feature:auth:end
use Carbon\CarbonImmutable;
// @feature:auth:start
use Firebase\JWT\JWT;
// @feature:auth:end
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
// @feature:auth:start
// @feature:redis:start
use Illuminate\Routing\Route;
// @feature:redis:end
// @feature:auth:end
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
// @feature:auth:start
// @feature:redis:start
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Gate;
// @feature:redis:end
// @feature:auth:end
use Illuminate\Support\Str;
use Monolog\Level;
use Monolog\LogRecord;
// @feature:auth:start
// @feature:redis:start
use Symfony\Component\HttpFoundation\Response;
// @feature:redis:end
// @feature:auth:end
use Tests\TestCase;

final class BoundaryTest extends TestCase
{
    public function test_failed_structured_logging_falls_back_without_disclosing_the_error(): void
    {
        $logFile = tempnam(sys_get_temp_dir(), 'ridhuan-report-');
        self::assertIsString($logFile);
        $previous = ini_set('error_log', $logFile);
        self::assertIsString($previous);
        try {
            Log::clearResolvedInstance('log');
            $this->app->bind('log', static function (): never {
                throw new \RuntimeException(
                    'fixture logger resolution failure',
                );
            });
            app(ExceptionHandler::class)->report(
                new \RuntimeException('private fixture exception'),
            );

            $contents = file_get_contents($logFile);
            self::assertIsString($contents);
            self::assertSame(
                1,
                substr_count(
                    $contents,
                    'request_failed (structured logger unavailable)',
                ),
            );
            self::assertStringNotContainsString(
                'private fixture exception',
                $contents,
            );
            self::assertStringNotContainsString(
                'fixture logger resolution failure',
                $contents,
            );
        } finally {
            ini_set('error_log', $previous);
            unlink($logFile);
        }
    }

    public function test_native_unique_conflict_never_exposes_sql_bindings_in_public_error(): void
    {
        $error = new UniqueConstraintViolationException(
            'pgsql',
            'INSERT INTO private_table VALUES (?)',
            ['private-fixture-password'],
            new \PDOException('fixture database detail'),
        );
        $response = app(ExceptionHandler::class)->render(
            Request::create('/api/auth/register', 'POST'),
            $error,
        );
        self::assertSame(409, $response->getStatusCode());
        self::assertSame(
            ['success' => false, 'message' => 'Resource already exists'],
            json_decode(
                (string) $response->getContent(),
                true,
                flags: JSON_THROW_ON_ERROR,
            ),
        );
    }

    public function test_a_database_outage_is_unavailable_and_a_query_bug_is_not(): void
    {
        $handler = app(ExceptionHandler::class);
        $render = static fn(
            string $message,
            int|string $code,
        ) => $handler->render(
            Request::create('/api/users'),
            new QueryException(
                'pgsql',
                'SELECT private_column FROM private_table',
                [],
                self::databaseError($message, $code),
            ),
        );
        foreach (
            [
                ['connection refused', '08006'],
                ['terminating connection', '57P01'],
                ['Too many connections', 1040],
                ['server closed the connection unexpectedly', 'HY000'],
            ]
            as [$message, $code]
        ) {
            $response = $render($message, $code);
            self::assertSame(503, $response->getStatusCode(), $message);
            self::assertStringNotContainsString(
                'private',
                (string) $response->getContent(),
            );
        }
        $bug = $render('undefined column', '42703');
        self::assertSame(500, $bug->getStatusCode());
        self::assertStringNotContainsString(
            'private',
            (string) $bug->getContent(),
        );
        self::assertNotNull($bug->headers->get('X-Request-ID'));
    }

    public function test_unauthorized_responses_carry_a_challenge(): void
    {
        $response = app(ExceptionHandler::class)->render(
            Request::create('/api/users'),
            new ApiException(401, 'Authentication required'),
        );
        self::assertSame('Bearer', $response->headers->get('WWW-Authenticate'));
    }

    /** PDO sets SQLSTATE text as the code, which the constructor does not accept. */
    private static function databaseError(
        string $message,
        int|string $code,
    ): \PDOException {
        $error = new \PDOException($message);
        new \ReflectionProperty(\Exception::class, 'code')->setValue(
            $error,
            $code,
        );

        return $error;
    }

    public function test_generator_invalid_concern_is_a_real_nonzero_exit_and_preserves_registry(): void
    {
        $before = file_get_contents(
            app_path('Support/Endpoint/EndpointId.php'),
        );
        foreach (['../Escape', 'Auth', 'invoice'] as $name) {
            self::assertSame(
                1,
                Artisan::call('make:backend-module', ['name' => $name]),
            );
        }
        self::assertSame(
            $before,
            file_get_contents(app_path('Support/Endpoint/EndpointId.php')),
        );
    }

    public function test_boolean_false_is_not_truthy_and_invalid_value_is_rejected(): void
    {
        config(['backend.cache' => 'false']);
        self::assertFalse(Settings::boolean('backend.cache'));
        config(['backend.cache' => 'wat']);
        $this->expectException(\InvalidArgumentException::class);
        Settings::boolean('backend.cache');
    }

    // @feature:auth:start
    public function test_jwt_claims_have_15_minute_expiry_and_check_audience_and_use(): void
    {
        config([
            'backend.jwt.secret' => str_repeat('a', 96),
            'backend.jwt.issuer' => 'fixture',
            'backend.jwt.audience' => 'fixture',
        ]);
        $user = new User();
        $user->id = Str::uuid()->toString();
        $user->email = 'fixture@example.com';
        // @feature:rbac:start
        $user->role_id = Str::uuid()->toString();
        // @feature:rbac:end
        $jwt = new JwtService(new Clock());
        $signed = $jwt->sign($user);
        $claims = $jwt->verify($signed);
        self::assertSame($user->id, $claims->userId);
        self::assertEqualsWithDelta(time() + 900, $claims->expiresAt, 2);
        $bad = JWT::encode(
            [
                'sub' => $user->id,
                'iat' => time(),
                'exp' => time() + 900,
                'iss' => 'fixture',
                'aud' => 'other',
                'tokenUse' => 'access',
            ],
            str_repeat('a', 96),
            'HS256',
        );
        $this->expectException(ApiException::class);
        $jwt->verify($bad);
    }
    // @feature:auth:end

    public function test_policy_rejects_required_reads_and_cached_streams_and_unknown_ids(): void
    {
        $registry = new EndpointRegistry();
        foreach (
            [
                '{"health.get":{"audit":"required"}}',
                // @feature:notifications:start
                '{"notification.stream":{"cache":"read"}}',
                // @feature:notifications:end
                '{"missing":{"audit":"none"}}',
                '{"health.get":{"typo":"read"}}',
            ]
            as $policy
        ) {
            config(['backend.policies' => $policy]);
            try {
                $registry->all();
                self::fail('Invalid policy was accepted');
            } catch (\InvalidArgumentException) {
                self::assertTrue(true);
            }
        }
    }

    public function test_public_contract_registry_covers_source_33_operations(): void
    {
        config(['backend.policies' => '{}']);
        $registry = new EndpointRegistry();
        $registry->verify();
        $all = $registry->all();
        self::assertGreaterThanOrEqual(6, count($all));
        // @feature:rbac:start
        // @feature:audit:start
        // @feature:uploads:start
        // @feature:notifications:start
        self::assertGreaterThanOrEqual(33, count($all));
        // @feature:notifications:end
        // @feature:uploads:end
        // @feature:audit:end
        // @feature:rbac:end
        $contents = file_get_contents(base_path('contracts/endpoints.json'));
        self::assertIsString($contents);
        $manifest = json_decode($contents, true, flags: JSON_THROW_ON_ERROR);
        self::assertIsArray($manifest);
        self::assertCount(33, $manifest['operations']);
        $fields = [
            'method',
            'path',
            'status',
            'authenticated',
            // @feature:rbac:start
            'permission',
            // @feature:rbac:end
            // @feature:audit:start
            'audit',
            // @feature:audit:end
            'capability',
            'rate',
            // @feature:redis:start
            'cache',
            // @feature:redis:end
        ];
        foreach ($manifest['operations'] as $operation) {
            if (!array_key_exists($operation['id'], $all)) {
                continue;
            }
            $definition = $registry->get($operation['id']);
            foreach ($fields as $field) {
                self::assertSame(
                    $operation[$field],
                    $definition->{$field},
                    $operation['id'] . ' ' . $field,
                );
            }
        }
    }

    public function test_time_instant_is_independent_of_presentation_zone_including_dst(): void
    {
        $instant = CarbonImmutable::parse('2026-03-08T06:30:00Z');
        foreach (
            [
                'Asia/Jakarta',
                'Asia/Makassar',
                'Asia/Jayapura',
                'America/New_York',
            ]
            as $zone
        ) {
            self::assertSame(
                $instant->getTimestamp(),
                $instant->setTimezone($zone)->getTimestamp(),
            );
        }
        self::assertSame(
            '03:30',
            $instant->addHour()->setTimezone('America/New_York')->format('H:i'),
        );
    }

    // @feature:auth:start
    // @feature:redis:start
    public function test_endpoint_cache_isolates_path_parameters_and_applies_security_headers_on_hit(): void
    {
        $secret = str_repeat('s', 64);
        $appKey = 'base64:' . base64_encode(str_repeat('k', 32));
        config([
            'app.env' => 'testing',
            'app.key' => $appKey,
            'backend.jwt.secret' => $secret,
            'backend.jwt.issuer' => 'fixture',
            'backend.jwt.audience' => 'fixture',
            'backend.cache' => true,
            'backend.rate.store' => 'file',
            'backend.cors' => 'http://localhost:3000',
            'backend.upload.mime' => 'image/png, image/jpeg, application/pdf',
            'database.connections.pgsql.database' => 'backend',
            'database.connections.pgsql.username' => 'backend',
            'database.connections.mysql.database' => 'backend',
            'database.connections.mysql.username' => 'backend',
            'cache.stores.redis' => ['driver' => 'array'],
            'cache.stores.access' => ['driver' => 'array'],
        ]);
        Cache::purge('redis');
        Cache::purge('access');

        $actor = new User();
        $actor->id = Str::uuid()->toString();
        $actor->email = 'actor@example.com';
        // @feature:rbac:start
        $actor->role_id = Str::uuid()->toString();
        // @feature:rbac:end
        $bearer = app(JwtService::class)->sign($actor);
        Cache::store('access')->put("access:v1:user:value:{$actor->id}", [
            'marker' => '',
            'value' => [
                'id' => $actor->id,
                // @feature:rbac:start
                'role_id' => $actor->role_id,
                // @feature:rbac:end
                'email' => $actor->email,
            ],
        ]);

        Auth::viaRequest('backend-jwt', static fn(): User => $actor);
        Gate::define('backend.permission', static fn(): bool => true);

        $middleware = app(EndpointMiddleware::class);
        $idA = Str::uuid()->toString();
        $idB = Str::uuid()->toString();

        $makeRequest = static function (string $id) use ($bearer): Request {
            $request = Request::create('/api/users/' . $id, 'GET');
            $request->headers->set('Authorization', 'Bearer ' . $bearer);
            $route = new Route(
                'GET',
                '/api/users/{id}',
                static fn(): null => null,
            );
            $route->name('user.get');
            $route->bind($request);
            $request->setRouteResolver(static fn(): Route => $route);

            return $request;
        };

        $calls = 0;
        $next = static function (Request $req) use (&$calls): Response {
            $calls++;

            return response()->json(['path' => $req->getPathInfo()]);
        };

        $firstA = $middleware->handle($makeRequest($idA), $next);
        $firstB = $middleware->handle($makeRequest($idB), $next);
        $cachedA = $middleware->handle($makeRequest($idA), $next);

        self::assertSame(2, $calls);
        self::assertSame(
            ['path' => '/api/users/' . $idA],
            json_decode(
                (string) $firstA->getContent(),
                true,
                flags: JSON_THROW_ON_ERROR,
            ),
        );
        self::assertSame(
            ['path' => '/api/users/' . $idB],
            json_decode(
                (string) $firstB->getContent(),
                true,
                flags: JSON_THROW_ON_ERROR,
            ),
        );
        self::assertSame(
            ['path' => '/api/users/' . $idA],
            json_decode(
                (string) $cachedA->getContent(),
                true,
                flags: JSON_THROW_ON_ERROR,
            ),
        );
        foreach ([$firstA, $firstB, $cachedA] as $response) {
            self::assertSame(
                'nosniff',
                $response->headers->get('X-Content-Type-Options'),
            );
            self::assertSame(
                'DENY',
                $response->headers->get('X-Frame-Options'),
            );
            self::assertSame(
                'no-referrer',
                $response->headers->get('Referrer-Policy'),
            );
            self::assertSame(
                SecurityHeaders::API_CSP,
                $response->headers->get('Content-Security-Policy'),
            );
        }
    }
    // @feature:redis:end
    // @feature:auth:end

    public function test_exception_responses_include_security_headers(): void
    {
        $response = app(ExceptionHandler::class)->render(
            Request::create('/api/users', 'GET'),
            new ApiException(401, 'Unauthorized'),
        );
        self::assertSame(401, $response->getStatusCode());
        self::assertSame(
            'nosniff',
            $response->headers->get('X-Content-Type-Options'),
        );
        self::assertSame('DENY', $response->headers->get('X-Frame-Options'));
        self::assertSame(
            SecurityHeaders::API_CSP,
            $response->headers->get('Content-Security-Policy'),
        );
    }

    public function test_production_cors_and_refresh_cookie_settings_fail_closed(): void
    {
        config([
            'app.env' => 'production',
            'app.key' => 'base64:' . base64_encode(str_repeat('k', 32)),
            'backend.provider' => 'postgresql',
            'backend.jwt.secret' => str_repeat('z', 64),
            'backend.refresh.secure' => true,
            'backend.cors' => '   ',
            'database.connections.pgsql.database' => 'backend',
            'database.connections.pgsql.username' => 'backend',
            'database.connections.pgsql.password' => 'StrongProdPassword!123',
        ]);
        try {
            Settings::validate();
            self::fail('Empty production CORS_ORIGINS must fail closed');
        } catch (\InvalidArgumentException $error) {
            self::assertSame('CORS_ORIGINS is mandatory', $error->getMessage());
        }

        // @feature:auth:start
        config([
            'backend.cors' => 'https://app.example.com',
            'backend.refresh.secure' => false,
            'backend.refresh.samesite' => 'lax',
        ]);
        try {
            Settings::validate();
            self::fail('Insecure production refresh cookie must fail closed');
        } catch (\InvalidArgumentException $error) {
            self::assertSame(
                'Production refresh cookies must be Secure',
                $error->getMessage(),
            );
        }

        config([
            'app.env' => 'testing',
            'backend.refresh.transport' => 'cookie',
            'backend.refresh.idle' => '7',
            'backend.refresh.secure' => false,
        ]);
        $issued = RefreshCookie::issue(
            response()->json(['ok' => true]),
            new Tokens('access', 'refresh-val'),
        );
        $cookie = $issued->headers->getCookies()[0] ?? null;
        self::assertNotNull($cookie);
        self::assertEqualsWithDelta(
            time() + 7 * 86400,
            $cookie->getExpiresTime(),
            5,
        );
        // @feature:auth:end
    }

    // @feature:notifications:start
    public function test_the_development_server_keeps_a_worker_free(): void
    {
        config([
            'backend.sse.connections' => '4',
            'backend.sse.perUser' => '2',
        ]);
        $before = getenv('PHP_CLI_SERVER_WORKERS');
        $refused = static function (StreamSlots $slots): bool {
            try {
                $slots->release($slots->acquire());

                return false;
            } catch (ApiException $error) {
                self::assertSame(503, $error->status);

                return true;
            }
        };
        try {
            putenv('PHP_CLI_SERVER_WORKERS');
            self::assertTrue($refused(new StreamSlots('cli-server', 'Linux')));
            self::assertFalse($refused(new StreamSlots('fpm-fcgi', 'Linux')));
            putenv('PHP_CLI_SERVER_WORKERS=2');
            $slots = new StreamSlots('cli-server', 'Linux');
            self::assertTrue(
                $refused(new StreamSlots('cli-server', 'Windows')),
            );
            $lease = $slots->acquire();
            self::assertTrue($refused($slots));
            $slots->release($lease);
        } finally {
            putenv(
                'PHP_CLI_SERVER_WORKERS' .
                    ($before === false ? '' : '=' . $before),
            );
        }
    }
    // @feature:notifications:end

    public function test_stream_slots_enforces_per_user_cap_and_redaction_processor_masks_secrets(): void
    {
        // @feature:notifications:start
        config([
            'backend.sse.connections' => '4',
            'backend.sse.perUser' => '2',
        ]);
        $slots = new StreamSlots();
        $userA = Str::uuid()->toString();
        $userB = Str::uuid()->toString();
        $leases = [];
        try {
            $leases[] = $slots->acquire($userA);
            $leases[] = $slots->acquire($userA);
            try {
                $slots->acquire($userA);
                self::fail('Third concurrent SSE slot for same user must fail');
            } catch (ApiException $error) {
                self::assertSame(429, $error->status);
            }
            $leases[] = $slots->acquire($userB);
            self::assertCount(3, $leases);
        } finally {
            foreach ($leases as $lease) {
                $slots->release($lease);
            }
        }
        // @feature:notifications:end

        $processor = new RedactSensitiveProcessor();
        $record = $processor(
            new LogRecord(
                datetime: new \DateTimeImmutable(),
                channel: 'test',
                level: Level::Info,
                message: 'event',
                context: [
                    'password' => 'secret123',
                    'nested' => [
                        'refresh_token' => 'tok',
                        'Authorization' => 'Bearer abc',
                        'otpCode' => '123456',
                        'safe' => 'ok',
                    ],
                ],
                extra: ['cookie' => 'sid=1', 'api_secret' => 'xyz'],
            ),
        );
        self::assertSame('[REDACTED]', $record->context['password']);
        self::assertIsArray($record->context['nested']);
        self::assertSame(
            '[REDACTED]',
            $record->context['nested']['refresh_token'],
        );
        self::assertSame(
            '[REDACTED]',
            $record->context['nested']['Authorization'],
        );
        self::assertSame('[REDACTED]', $record->context['nested']['otpCode']);
        self::assertSame('ok', $record->context['nested']['safe']);
        self::assertSame('[REDACTED]', $record->extra['cookie']);
        self::assertSame('[REDACTED]', $record->extra['api_secret']);
    }
}
