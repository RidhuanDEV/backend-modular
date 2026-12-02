<?php

declare(strict_types=1);

// @feature:auth:start
use App\Infrastructure\Database\HardeningBackfill;
// @feature:auth:end
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // @feature:auth:start
        Schema::create('refresh_families', function (Blueprint $t): void {
            $t->engine = 'InnoDB';
            $t->charset = 'utf8mb4';
            $t->collation = 'utf8mb4_unicode_ci';
            $t->uuid('id')->primary();
            $t->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $t->dateTime('expires_at', 6);
            $t->dateTime('revoked_at', 6)->nullable();
            $t->index(['expires_at', 'revoked_at']);
            $t->dateTime('created_at', 6);
            $t->dateTime('updated_at', 6);
        });
        // @feature:auth:end
        // @feature:notifications:start
        Schema::table('notifications', function (Blueprint $t): void {
            $t->bigInteger('sequence')->nullable();
        });
        Schema::create('notification_counters', function (Blueprint $t): void {
            $t->engine = 'InnoDB';
            $t->charset = 'utf8mb4';
            $t->collation = 'utf8mb4_unicode_ci';
            $t->foreignUuid('recipient_id')->primary()->constrained('users')->cascadeOnDelete();
            $t->bigInteger('sequence')->default(0);
            $t->dateTime('created_at', 6);
            $t->dateTime('updated_at', 6);
        });
        // @feature:notifications:end
        // @feature:email-worker:start
        Schema::create('email_jobs', function (Blueprint $t): void {
            $t->engine = 'InnoDB';
            $t->charset = 'utf8mb4';
            $t->collation = 'utf8mb4_unicode_ci';
            $t->uuid('id')->primary();
            $t->foreignUuid('notification_id')->unique()->constrained('notifications')->cascadeOnDelete();
            $t->string('recipient');
            $t->string('title', 160);
            $t->text('body');
            $t->string('status', 16)->default('PENDING');
            $t->integer('attempts')->default(0);
            $t->dateTime('available_at', 6);
            $t->uuid('lease_id')->nullable();
            $t->dateTime('lease_until', 6)->nullable();
            $t->dateTime('completed_at', 6)->nullable();
            $t->index(['status', 'available_at', 'lease_until']);
            $t->dateTime('created_at', 6);
            $t->dateTime('updated_at', 6);
        });
        // @feature:email-worker:end
        // @feature:auth:start
        HardeningBackfill::run();
        Schema::table('refresh_tokens', function (Blueprint $t): void {
            $t->foreign('family_id')->references('id')->on('refresh_families')->cascadeOnDelete();
        });
        // @feature:auth:end
        // @feature:notifications:start
        Schema::table('notifications', function (Blueprint $t): void {
            $t->bigInteger('sequence')->nullable(false)->change();
            $t->unique(['recipient_id', 'sequence']);
        });
        // @feature:notifications:end
    }

    public function down(): void
    {
        // @feature:email-worker:start
        Schema::dropIfExists('email_jobs');
        // @feature:email-worker:end
        // @feature:notifications:start
        Schema::dropIfExists('notification_counters');
        Schema::table('notifications', function (Blueprint $t): void {
            $t->dropUnique(['recipient_id', 'sequence']);
            $t->dropColumn('sequence');
        });
        // @feature:notifications:end
        // @feature:auth:start
        Schema::table('refresh_tokens', function (Blueprint $t): void {
            $t->dropForeign(['family_id']);
        });
        Schema::dropIfExists('refresh_families');
        // @feature:auth:end
    }
};
