<?php

declare(strict_types=1);

namespace App\Providers;

// @feature:rbac && redis:start
use App\Infrastructure\Cache\AccessCache;
// @feature:rbac && redis:end
// @feature:uploads:start
use App\Infrastructure\Storage\LaravelStorage;
use App\Infrastructure\Storage\ObjectStorage;
// @feature:uploads:end
// @feature:auth:start
use App\Modules\Auth\Services\Actor;
use App\Modules\Auth\Services\JwtService;
use App\Modules\Users\Models\User;
// @feature:auth:end
// @feature:rbac:start
use App\Modules\Users\Policies\AccessPolicy;
// @feature:rbac:end
use App\Support\Config\Settings;
use App\Support\Endpoint\EndpointRegistry;
use App\Support\Observability\EndpointDocumentation;
// @feature:otel:start
use App\Support\Observability\Telemetry;
// @feature:otel:end
use Dedoc\Scramble\Scramble;
use Illuminate\Database\Eloquent\Model;
// @feature:otel:start
use Illuminate\Database\Events\QueryExecuted;
// @feature:otel:end
// @feature:auth:start
use Illuminate\Http\Request;
// @feature:auth:end
use Illuminate\Routing\Route;
// @feature:auth:start
use Illuminate\Support\Facades\Auth;
// @feature:auth:end
// @feature:otel:start
use Illuminate\Support\Facades\DB;
// @feature:otel:end
// @feature:rbac:start
use Illuminate\Support\Facades\Gate;
// @feature:rbac:end
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        Scramble::ignoreDefaultRoutes();
        // @feature:uploads:start
        $this->app->bind(ObjectStorage::class, LaravelStorage::class);
        // @feature:uploads:end
        // @feature:auth:start
        $this->app->scoped(Actor::class);
        // @feature:auth:end
        // @feature:otel:start
        $this->app->scoped(Telemetry::class);
        // @feature:otel:end
        $this->app->singleton(EndpointRegistry::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Model::preventLazyLoading(!app()->isProduction());
        // @feature:otel:start
        DB::listen(function (QueryExecuted $event): void {
            app(Telemetry::class)->measure('db.query', $event->time / 1000);
        });
        // @feature:otel:end
        $this->loadMigrationsFrom(
            database_path('migrations/' . Settings::string('backend.provider')),
        );
        // @feature:auth:start
        Auth::viaRequest('backend-jwt', function (Request $request): ?User {
            $token = $request->bearerToken();
            if ($token === null) {
                return null;
            }
            $claims = app(JwtService::class)->verify($token);

            return User::query()->find($claims->userId);
        });
        // @feature:auth:end
        // @feature:rbac:start
        Gate::define('backend.permission', function (
            User $user,
            string $permission,
            bool $live,
        ): bool {
            // @feature:redis:start
            if (!$live) {
                return app(AccessCache::class)->permits($user, $permission);
            }
            // @feature:redis:end

            return app(AccessPolicy::class)->permits($user, $permission);
        });
        // @feature:rbac:end
        $documentation = Scramble::configure();
        $documentation->routes(
            fn(Route $route): bool => $route->getName() !== null,
        );
        $documentation->withOperationTransformers(EndpointDocumentation::class);
        Scramble::throwOnError();
    }
}
