# Testing

| Command | Covers |
|---|---|
| `uv run --locked python scripts/verify.py` | Formatting, lint, strict types, unit tests and OpenAPI |
| `uv run --locked pytest tests/integration` | Real database. Needs `TEST_DB_PROVIDER` and `TEST_DATABASE_URL`, and `TEST_REDIS_URL` for the access cache |

Use a database that may be deleted. Integration tests create and remove data.

For every new endpoint, test a request without a token (401), without the permission (403), with invalid input (400) and with another user's data (404).
<!-- @feature:redis && auth:start -->

Access cache tests start two instances, change a permission on one and check the next request on the other. Keep that test when you change the cache.
<!-- @feature:redis && auth:end -->
