<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Modules\Notifications\Models\EmailJob;
use App\Support\Config\Settings;
// @feature:otel:start
use App\Support\Observability\Telemetry;
// @feature:otel:end
use Illuminate\Console\Command;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

final class NotificationDeliver extends Command
{
    protected $signature = 'notifications:deliver {job} {lease}';

    protected $description = 'Internal fenced child delivery; never completes SQL jobs';

    protected $hidden = true;

    public function handle(): int
    {
        $jobId = $this->argument('job');
        $leaseId = $this->argument('lease');
        $delivered = false;
        // @feature:otel:start
        $telemetry = app(Telemetry::class);
        $scope = $telemetry->start('email.deliver');
        $started = microtime(true);
        // @feature:otel:end
        try {
            if (
                !Str::isUuid($jobId) ||
                !Str::isUuid($leaseId) ||
                !Settings::boolean('backend.smtp')
            ) {
                throw new \RuntimeException('Invalid child context');
            }
            $job = EmailJob::query()
                ->whereKey($jobId)
                ->where('lease_id', $leaseId)
                ->where('status', 'PENDING')
                ->where('lease_until', '>', now('UTC'))
                ->first();
            if ($job === null) {
                throw new \RuntimeException('Lost lease');
            }
            if (
                preg_match('/[\r\n\0]/', $job->title) === 1 ||
                preg_match('/[\r\n\0]/', $job->recipient) === 1
            ) {
                throw new \RuntimeException('Invalid email header characters');
            }
            $recipient = $this->resolveRecipient($job->recipient);
            DB::disconnect();
            Mail::raw($job->body, function (Message $message) use (
                $job,
                $recipient,
            ): void {
                $message->to($recipient)->subject($job->title);
            });
            $delivered = true;
        } catch (Throwable) {
            /* Bounded IPC reports outcome; SMTP details stay private. */
        }
        // @feature:otel:start
        $telemetry->finish(
            $scope,
            'email.deliver',
            $delivered ? 200 : 500,
            microtime(true) - $started,
        );
        // @feature:otel:end
        $this->output->write(
            json_encode(['delivered' => $delivered], JSON_THROW_ON_ERROR),
        );

        return self::SUCCESS;
    }

    private function resolveRecipient(string $recipient): string
    {
        if (app()->environment('production')) {
            return $recipient;
        }
        $sink = trim(Settings::string('backend.mail.sink'));
        if ($sink !== '') {
            if (preg_match('/[\r\n\0]/', $sink) === 1) {
                throw new \RuntimeException('Invalid MAIL_SINK_ADDRESS');
            }

            return $sink;
        }
        $at = strrpos($recipient, '@');
        $domain =
            $at === false ? '' : strtolower(trim(substr($recipient, $at + 1)));
        $allowed = array_values(
            array_filter(
                array_map(
                    static fn(string $item): string => strtolower(trim($item)),
                    explode(
                        ',',
                        Settings::string('backend.mail.allowedDomains'),
                    ),
                ),
                static fn(string $item): bool => $item !== '',
            ),
        );
        if ($domain === '' || !in_array($domain, $allowed, true)) {
            throw new \RuntimeException(
                'Non-production email recipient blocked; configure MAIL_SINK_ADDRESS or MAIL_ALLOWED_DOMAINS',
            );
        }

        return $recipient;
    }
}
