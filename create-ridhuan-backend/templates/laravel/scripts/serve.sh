#!/bin/sh
# Development server with several workers, so an open notification stream does
# not block other requests. `php artisan serve` leaves extra workers running
# after Ctrl+C, so this replaces the shell with PHP itself.
set -eu
cd "$(dirname "$0")/../public"
export PHP_CLI_SERVER_WORKERS="${PHP_CLI_SERVER_WORKERS:-6}"
exec php -S "127.0.0.1:${1:-8000}" \
  ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php
