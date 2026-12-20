# Testing

| Command | Covers |
|---|---|
| `dotnet test tests/ModularBackend.UnitTests` | Rules without a database |
| `dotnet test tests/ModularBackend.IntegrationTests` | Real database and Redis. Needs `Database__Provider`, `Database__ConnectionString` and `Redis__ConnectionString` |

Use a database that may be deleted. Integration tests create and remove data.

For every new endpoint, test a request without a token (401), without the permission (403), with invalid input (400) and with another user's data (404).
<!-- @feature:redis && auth:start -->

Access cache tests start two instances, change a permission on one and check the next request on the other. Keep that test when you change the cache.
<!-- @feature:redis && auth:end -->
