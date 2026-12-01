<?php

declare(strict_types=1);

namespace App\Infrastructure\RateLimit;

use App\Support\Config\Settings;
use App\Support\Http\ApiException;
use Illuminate\Filesystem\Filesystem;

final class StreamSlots
{
    /** @return non-empty-list<resource> */
    public function acquire(?string $userId = null): array
    {
        $instance = gethostname();
        if ($instance === false || $instance === '') {
            throw new ApiException(503, 'SSE instance identity unavailable');
        }
        $directory = storage_path('framework/sse/' . hash('sha256', $instance));
        if (!is_dir($directory)) {
            new Filesystem()->makeDirectory($directory, 0700, true, true);
        }
        if (!is_dir($directory)) {
            throw new ApiException(503, 'SSE admission unavailable');
        }
        $handles = [];
        if ($userId !== null && $userId !== '') {
            $userHash = hash('sha256', $userId);
            $userLimit = Settings::integer('backend.sse.perUser', 1, 64);
            $userHandle = $this->acquireFromPrefix(
                $directory . '/user-' . $userHash . '-',
                $userLimit,
            );
            if ($userHandle === null) {
                throw new ApiException(
                    429,
                    'Per-user SSE connection limit reached',
                );
            }
            $handles[] = $userHandle;
        }
        $instanceHandle = $this->acquireFromPrefix(
            $directory . '/',
            Settings::integer('backend.sse.connections', 1, 1024),
        );
        if ($instanceHandle === null) {
            $this->release($handles);
            throw new ApiException(503, 'SSE connection budget exhausted');
        }
        $handles[] = $instanceHandle;

        return $handles;
    }

    /** @param list<resource> $handles */
    public function release(array $handles): void
    {
        foreach (array_reverse($handles) as $handle) {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    /** @return resource|null */
    private function acquireFromPrefix(string $prefix, int $limit)
    {
        for ($slot = 0; $slot < $limit; $slot++) {
            $handle = fopen($prefix . $slot . '.lock', 'c');
            if ($handle === false) {
                continue;
            }
            if (flock($handle, LOCK_EX | LOCK_NB)) {
                return $handle;
            }
            fclose($handle);
        }

        return null;
    }
}
