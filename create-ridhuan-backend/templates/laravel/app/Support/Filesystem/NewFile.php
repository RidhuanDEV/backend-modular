<?php

declare(strict_types=1);

namespace App\Support\Filesystem;

use RuntimeException;
use Throwable;

final class NewFile
{
    /** @return array{dev: int, ino: int, ctime: int} */
    public static function write(
        string $path,
        string $content,
        bool $private = false,
    ): array {
        $mask = $private && PHP_OS_FAMILY !== 'Windows' ? umask(0077) : null;
        try {
            $handle = @fopen($path, 'xb');
        } finally {
            if ($mask !== null) {
                umask($mask);
            }
        }
        if ($handle === false) {
            throw new RuntimeException('Cannot exclusively create ' . $path);
        }

        $identity = fstat($handle);
        try {
            if (
                $identity === false ||
                ($mask !== null && ($identity['mode'] & 0777) !== 0600) ||
                @fwrite($handle, $content) !== strlen($content) ||
                !@fflush($handle) ||
                !@fclose($handle)
            ) {
                throw new RuntimeException('Cannot write ' . $path);
            }
        } catch (Throwable $failure) {
            if (is_resource($handle)) {
                @fclose($handle);
            }
            if ($identity !== false) {
                try {
                    self::remove($path, $identity);
                } catch (RuntimeException $cleanup) {
                    throw new RuntimeException(
                        $cleanup->getMessage(),
                        0,
                        $failure,
                    );
                }
            }

            throw $failure;
        }

        return $identity;
    }

    /** @param array{dev: int, ino: int, ctime: int} $identity */
    public static function remove(
        string $path,
        array $identity,
        bool $directory = false,
    ): void {
        clearstatcache(true, $path);
        $current = @lstat($path);
        if (
            $current === false ||
            is_link($path) ||
            is_dir($path) !== $directory ||
            $identity['dev'] !== $current['dev'] ||
            $identity['ino'] !== $current['ino'] ||
            ($identity['ino'] === 0 && $identity['ctime'] !== $current['ctime'])
        ) {
            throw new RuntimeException('Owned path changed: ' . $path);
        }
        if (!($directory ? @rmdir($path) : @unlink($path))) {
            throw new RuntimeException('Cannot remove owned path: ' . $path);
        }
    }
}
