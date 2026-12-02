<?php

declare(strict_types=1);

namespace App\Console\Commands;

// @feature:rbac:start
use App\Modules\Permissions\Models\Permission;
use App\Modules\Roles\Models\Role;
// @feature:rbac:end
use App\Modules\Users\Models\User;
use App\Support\Config\Settings;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

final class BackendSeed extends Command
{
    protected $signature = 'backend:seed';

    protected $description = 'Idempotent explicit seed; existing credentials/grants preserved';

    public function handle(): int
    {
        Settings::validate();
        $password = Settings::string('backend.seed.password');
        $production = Settings::string('app.env') === 'production';
        if (
            strlen($password) < ($production ? 12 : 6) ||
            strlen($password) > 72 ||
            ($production &&
                in_array(
                    strtolower($password),
                    ['password123', 'changeme', 'password'],
                    true,
                ))
        ) {
            $this->error('Invalid ADMIN_PASSWORD');

            return self::FAILURE;
        }
        DB::transaction(function () use ($password): void {
            // @feature:rbac:start
            Role::query()->firstOrCreate(['name' => 'user']);
            $admin = Role::query()->firstOrCreate(['name' => 'admin']);
            foreach (
                [
                    'manage_users',
                    'manage_roles',
                    'manage_permissions',
                    // @feature:uploads:start
                    'manage_uploads',
                    // @feature:uploads:end
                    // @feature:notifications:start
                    'manage_notifications',
                    // @feature:notifications:end
                ]
                as $name
            ) {
                $permission = Permission::query()->firstOrCreate([
                    'name' => $name,
                ]);
                if ($admin->wasRecentlyCreated) {
                    $admin
                        ->permissions()
                        ->syncWithoutDetaching([$permission->id]);
                }
            }
            // @feature:rbac:end
            $email = mb_strtolower(
                trim(Settings::string('backend.seed.email')),
            );
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                throw new \InvalidArgumentException('Invalid ADMIN_EMAIL');
            }
            if (!User::withTrashed()->where('email', $email)->exists()) {
                User::query()->create([
                    'email' => $email,
                    'password' => Hash::make($password),
                    // @feature:rbac:start
                    'role_id' => $admin->id,
                    // @feature:rbac:end
                ]);
            }
        });
        $this->info('Seed completed without replacing existing credentials');

        return self::SUCCESS;
    }
}
