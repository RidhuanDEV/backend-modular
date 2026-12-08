<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Support\Filesystem\NewFile;
use Closure;
use RuntimeException;
use Throwable;

final class ModuleFiles
{
    private readonly string $root;

    /** @var Closure(string, string): bool */
    private readonly Closure $move;

    /** @param (Closure(string, string): bool)|null $move */
    public function __construct(string $root, ?Closure $move = null)
    {
        $resolved = realpath($root);
        if ($resolved === false || !is_dir($resolved)) {
            throw new RuntimeException('The project root does not exist');
        }
        $this->root = self::normalize($resolved);
        $this->move =
            $move ??
            static fn(string $from, string $to): bool => @rename($from, $to);
    }

    /** @param Closure(): void $operation */
    public function withLock(Closure $operation): void
    {
        $path = $this->root . '/.backend-module.lock';
        $identity = $this->makeDirectory($path);
        try {
            $operation();
        } finally {
            NewFile::remove($path, $identity, directory: true);
        }
    }

    public function read(string $path): string
    {
        $path = $this->checked($path);
        $content = is_file($path) ? @file_get_contents($path) : false;
        if ($content === false) {
            throw new RuntimeException('Cannot read generator input: ' . $path);
        }

        return $content;
    }

    /** @param array<string, string> $outputs */
    public function commit(
        array $outputs,
        string $metadata,
        string $original,
        string $replacement,
    ): void {
        foreach (array_keys($outputs) as $path) {
            if (file_exists($this->checked($path))) {
                throw new RuntimeException(
                    'Existing output is preserved: ' . $path,
                );
            }
        }
        $this->requireOriginal($metadata, $original);
        $created = [];
        try {
            foreach ($outputs as $path => $content) {
                $path = $this->checked($path);
                $this->createParents(dirname($path), $created);
                $created[] = [$path, NewFile::write($path, $content), false];
            }
            $this->replace($metadata, $original, $replacement);
        } catch (Throwable $failure) {
            $cleanupErrors = [];
            foreach (
                array_reverse($created)
                as [$path, $identity, $directory]
            ) {
                try {
                    NewFile::remove($path, $identity, $directory);
                } catch (RuntimeException $cleanup) {
                    $cleanupErrors[] = $cleanup->getMessage();
                }
            }
            if ($cleanupErrors !== []) {
                throw new RuntimeException(
                    implode('; ', $cleanupErrors),
                    0,
                    $failure,
                );
            }

            throw $failure;
        }
    }

    private function checked(string $path): string
    {
        $path = self::normalize($path);
        if (
            !str_starts_with($path, $this->root . '/') ||
            preg_match('#/(?:\.{1,2})(?:/|$)#', $path)
        ) {
            throw new RuntimeException(
                'Generated path is outside the project: ' . $path,
            );
        }
        for (
            $part = $path;
            $part !== $this->root;
            $part = self::normalize(dirname($part))
        ) {
            clearstatcache(true, $part);
            $resolved = realpath($part);
            if (
                is_link($part) ||
                ($resolved !== false && self::normalize($resolved) !== $part)
            ) {
                throw new RuntimeException(
                    'Generated path is redirected: ' . $part,
                );
            }
        }

        return $path;
    }

    /** @param list<array{string, array{dev: int, ino: int, ctime: int}, bool}> $created */
    private function createParents(string $path, array &$created): void
    {
        if (!is_dir($path)) {
            $this->createParents(dirname($path), $created);
            $created[] = [$path, $this->makeDirectory($path), true];
        }
    }

    /** @return array{dev: int, ino: int, ctime: int} */
    private function makeDirectory(string $path): array
    {
        if (!@mkdir($path)) {
            throw new RuntimeException(
                'Cannot exclusively create directory: ' . $path,
            );
        }
        $identity = @lstat($path);
        if ($identity === false) {
            throw new RuntimeException(
                'Cannot identify owned directory: ' . $path,
            );
        }

        return $identity;
    }

    private function requireOriginal(string $path, string $original): void
    {
        if ($this->read($path) !== $original) {
            throw new RuntimeException('Generator input changed: ' . $path);
        }
    }

    private function replace(
        string $path,
        string $original,
        string $content,
    ): void {
        $path = $this->checked($path);
        $stage =
            dirname($path) .
            '/.backend-module-' .
            bin2hex(random_bytes(16)) .
            '.tmp';
        $identity = NewFile::write($stage, $content);
        $moved = false;
        try {
            if (PHP_OS_FAMILY !== 'Windows') {
                $mode = @fileperms($path);
                if ($mode === false || !@chmod($stage, $mode & 0777)) {
                    throw new RuntimeException(
                        'Cannot preserve generator input mode: ' . $path,
                    );
                }
            }
            $this->requireOriginal($path, $original);
            $moved = ($this->move)($stage, $path);
            if (!$moved) {
                throw new RuntimeException(
                    'Cannot replace generator input: ' . $path,
                );
            }
        } finally {
            if (!$moved) {
                NewFile::remove($stage, $identity);
            }
        }
    }

    private static function normalize(string $path): string
    {
        return PHP_OS_FAMILY === 'Windows'
            ? str_replace('\\', '/', $path)
            : $path;
    }
}
