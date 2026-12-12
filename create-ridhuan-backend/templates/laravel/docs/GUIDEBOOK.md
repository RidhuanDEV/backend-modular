# Laravel module guidebook

## Start

Use the [README](../README.md) for setup and the [codebase map](../AGENTS.md#codebase-map) to locate existing helpers. In a CLI project, check `backend-template.json` for the selected database and features. Keep the generated `.env` private and follow `GETTING-STARTED.md` for startup.

Use a disposable **full** project for this exercise. The generated controller needs authentication, its policy needs RBAC, and mutations depend on audit. If your project omits any of these, create a separate example with `--preset full`. Use synthetic records and an isolated database. Keep the server offline while modifying routes.

## PaymentHistory walkthrough

The exercise allows a signed-in user with the appropriate permission to read only their own history. The starting scaffold provides five CRUD actions and a sample `name` field. Treat that field as a synthetic label. Never store real payment details in the exercise.

From the project root, install dependencies if you deferred installation, then generate the concern once.

```sh
composer install --no-interaction --prefer-dist
php artisan make:backend-module PaymentHistory
```

1. Inspect `app/Modules/PaymentHistory/`. The generator creates a model, data object, request, resource, policy, service, controller and `endpoints.php`. It also extends `app/Support/Endpoint/EndpointId.php`. The module ID is `payment_history`, the table is `payment_histories`, and the collection path is `/api/payment_histories`. A second invocation must fail with `Existing module is preserved`. Compare the working tree before and after the retry.
2. Review both `database/migrations/postgresql/` and `database/migrations/mysql/`. Each draft ends in `_create_payment_histories.php`. Before the first migration, add a required UUID `owner_id` compatible with the users table and an index on `(owner_id, id)`. Preserve the provider-specific timestamp definitions. For a released table, add a new migration and backfill existing rows before enforcing a required owner.
3. Keep the generated `manage_payment_history` permission check on both read endpoints. Provision this permission explicitly and grant it only to the exercise role. For read-only history, remove the create, update and delete registrations, enum cases and controller actions together. Restrict fixture writes to test setup. Keep the controller thin and pass `$this->actor->user()` into the service.
4. In `Services/PaymentHistoryService.php`, import `App\Modules\PaymentHistory\Policies\PaymentHistoryPolicy` and inject it as `$this->policy`. Replace the generated unscoped lookup with the following method. The generated policy delegates to `AccessPolicy::permits`.

```php
public function get(string $id, User $actor): PaymentHistory
{
    if (!$this->policy->manage($actor)) {
        throw new ApiException(403, 'Forbidden');
    }

    return PaymentHistory::query()
        ->where('owner_id', $actor->id)
        ->whereKey($id)
        ->first() ?? throw new ApiException(404, 'Not found');
}
```

Apply the same permission and owner filter to the list **before** sorting and pagination. Cap the page size at 100. Keep `owner_id` out of writable fields. Return `PaymentHistoryResource` through `Api::resource` for a detail and use `Api::data` for the collection. Reuse `BackendRequest` and `Input` for strict validation. Never accept the owner from a query string or request body.

## Verification

Run the contract checks after editing, then migrate each disposable provider independently. Check `DB_PROVIDER` and the database name before using the migration command.

```sh
composer validate --no-check-publish
php artisan backend:verify-contract
php artisan backend:openapi-export
composer build
composer analyse
php artisan backend:migrate --force
php vendor/bin/phpunit
```

Add an HTTP feature test that seeds two users and one synthetic row per owner. Confirm anonymous access yields 401, a user without the grant gets 403, and the permitted owner gets 200. A different permitted user must get the same 404 as for an unknown ID. Test an empty list, pagination boundaries, and the absence of foreign records. Inspect the exported OpenAPI document for only the retained operations. Run the same tests against PostgreSQL and MySQL.

## Operations

Start the isolated app with `php artisan serve --host=127.0.0.1 --port=8000` and check `/health`, `/live` and `/ready`. Trace failures by request ID and keep tokens, personal data and credentials out of logs. Stop the development server with Ctrl+C. For a failed rollout, revoke the new grant, restore the previous application version and retain the additive schema. Plan a forward migration for any data correction. Avoid dropping tables or rewriting applied migrations.
