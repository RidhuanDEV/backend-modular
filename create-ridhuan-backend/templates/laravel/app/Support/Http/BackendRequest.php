<?php

declare(strict_types=1);

namespace App\Support\Http;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\ValidationException;
use stdClass;

abstract class BackendRequest extends FormRequest
{
    /** @return array<string, list<string>> */
    abstract public function rules(): array;

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->refuseMalformedBody();
        $this->refuseUnknownFields();
        $email = $this->input('email');
        if (is_string($email)) {
            $this->merge(['email' => mb_strtolower(trim($email))]);
        }
    }

    /** Laravel reads a broken or non-object JSON body as an empty one. */
    private function refuseMalformedBody(): void
    {
        if ($this->isMethod('GET') || !$this->isJson()) {
            return;
        }
        $body = json_decode($this->getContent());
        // An empty PHP array is also how clients written in PHP send {}.
        if (!($body instanceof stdClass) && $body !== []) {
            throw ValidationException::withMessages([
                'body' => 'Expected a JSON object',
            ]);
        }
    }

    /** Laravel drops fields without a rule, which hides client mistakes. */
    private function refuseUnknownFields(): void
    {
        $known = array_map(
            static fn(string $name): string => explode('.', $name)[0],
            array_keys($this->rules()),
        );
        $unknown = array_diff(array_keys($this->all()), $known);
        if ($unknown !== []) {
            $messages = [];
            foreach ($unknown as $name) {
                $messages[$name] = 'Unknown field';
            }
            throw ValidationException::withMessages($messages);
        }
    }

    protected function passedValidation(): void
    {
        $password = $this->input('password');
        if (is_string($password) && strlen($password) > 72) {
            throw ValidationException::withMessages([
                'password' => 'Maximum 72 UTF-8 bytes',
            ]);
        }
    }
}
