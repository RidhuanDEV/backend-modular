<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Console\Commands\ModuleFiles;
use App\Support\Filesystem\NewFile;
use PHPUnit\Framework\TestCase;
use RuntimeException;

final class ModuleFilesTest extends TestCase
{
    private string $root;

    protected function setUp(): void
    {
        $this->root =
            realpath(sys_get_temp_dir()) .
            '/ridhuan-module-' .
            bin2hex(random_bytes(8));
        self::assertTrue(mkdir($this->root, 0700));
    }

    protected function tearDown(): void
    {
        foreach (
            ['.env', 'feature/Record.php', 'migration.php', 'endpoints.php']
            as $file
        ) {
            $path = $this->root . '/' . $file;
            if (is_file($path)) {
                unlink($path);
            }
        }
        if (is_dir($this->root . '/feature')) {
            rmdir($this->root . '/feature');
        }
        rmdir($this->root);
    }

    public function test_private_file_creation_restores_umask_and_preserves_existing_content(): void
    {
        $path = $this->root . '/.env';
        $mask = umask();
        NewFile::write($path, "APP_NAME=Fixture\n", private: true);
        self::assertSame($mask, umask());
        if (PHP_OS_FAMILY !== 'Windows') {
            self::assertSame(0600, fileperms($path) & 0777);
        }

        try {
            NewFile::write($path, 'replacement', private: true);
            self::fail('Expected exclusive creation to fail');
        } catch (RuntimeException $error) {
            self::assertStringContainsString(
                'Cannot exclusively create',
                $error->getMessage(),
            );
        }
        self::assertSame("APP_NAME=Fixture\n", file_get_contents($path));
        self::assertSame($mask, umask());
    }

    public function test_failed_commit_rolls_back_owned_outputs_and_retry_succeeds(): void
    {
        $enum = $this->root . '/endpoints.php';
        $model = $this->root . '/feature/Record.php';
        $migration = $this->root . '/migration.php';
        $outputs = [$model => 'model', $migration => 'migration'];
        NewFile::write($enum, 'original');
        $failing = new ModuleFiles(
            $this->root,
            static fn(string $from, string $to): bool => false,
        );
        try {
            $failing->withLock(
                fn() => $failing->commit(
                    $outputs,
                    $enum,
                    'original',
                    'updated',
                ),
            );
            self::fail('Expected metadata write to fail');
        } catch (RuntimeException $error) {
            self::assertStringContainsString(
                'Cannot replace generator input',
                $error->getMessage(),
            );
        }

        self::assertSame('original', file_get_contents($enum));
        self::assertFileDoesNotExist($model);
        self::assertDirectoryDoesNotExist(dirname($model));
        self::assertFileDoesNotExist($migration);
        self::assertSame(['.', '..', 'endpoints.php'], scandir($this->root));

        $writer = new ModuleFiles($this->root);
        $writer->withLock(
            fn() => $writer->commit($outputs, $enum, 'original', 'updated'),
        );
        self::assertSame('model', file_get_contents($model));
        self::assertSame('migration', file_get_contents($migration));
        self::assertSame('updated', file_get_contents($enum));
    }

    public function test_existing_output_is_rejected_before_other_files_are_written(): void
    {
        $enum = $this->root . '/endpoints.php';
        $model = $this->root . '/feature/Record.php';
        $migration = $this->root . '/migration.php';
        NewFile::write($enum, 'original');
        NewFile::write($migration, 'existing');
        $writer = new ModuleFiles($this->root);
        try {
            $writer->withLock(
                fn() => $writer->commit(
                    [$model => 'model', $migration => 'generated migration'],
                    $enum,
                    'original',
                    'updated',
                ),
            );
            self::fail('Expected existing output to be preserved');
        } catch (RuntimeException $error) {
            self::assertStringContainsString(
                'Existing output is preserved',
                $error->getMessage(),
            );
        }

        self::assertFileDoesNotExist($model);
        self::assertSame('existing', file_get_contents($migration));
        self::assertSame('original', file_get_contents($enum));
    }
}
