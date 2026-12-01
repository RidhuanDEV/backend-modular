<?php

declare(strict_types=1);

namespace App\Support\Observability;

use Monolog\LogRecord;
use Monolog\Processor\ProcessorInterface;

final class RedactSensitiveProcessor implements ProcessorInterface
{
    private const SENSITIVE_KEY_PATTERN = '/password|token|authorization|cookie|secret|otp/i';

    public function __invoke(LogRecord $record): LogRecord
    {
        return $record->with(
            context: $this->redact($record->context),
            extra: $this->redact($record->extra),
        );
    }

    /**
     * @param array<mixed> $data
     * @return array<mixed>
     */
    private function redact(array $data): array
    {
        $sanitized = [];
        foreach ($data as $key => $value) {
            if (
                is_string($key) &&
                preg_match(self::SENSITIVE_KEY_PATTERN, $key) === 1
            ) {
                $sanitized[$key] = '[REDACTED]';
                continue;
            }
            $sanitized[$key] = is_array($value)
                ? $this->redact($value)
                : $value;
        }

        return $sanitized;
    }
}
