using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;
using ModularBackend.Tests;

namespace ModularBackend.ContractTests;

[TestClass]
public sealed class HttpContractTests
{
    [TestMethod]
    public async Task RateLimitedResponseUsesConfiguredWindow()
    {
        await using var host = new TestHost(
            new Dictionary<string, string?>
            {
                ["Rate:Store"] = "memory",
                ["Rate:Public:Max"] = "1",
                ["Rate:Public:WindowMs"] = "7000",
            }
        );
        using var client = host.CreateClient();
        using var initial = await client.GetAsync("/docs/openapi.json");
        Assert.AreEqual(HttpStatusCode.OK, initial.StatusCode);
        using var limited = await client.GetAsync("/docs/openapi.json");
        Assert.AreEqual(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.IsTrue(
            limited.Headers.RetryAfter?.Delta is { } delay
                && delay >= TimeSpan.FromSeconds(1)
                && delay <= TimeSpan.FromSeconds(7)
        );
    }

    // @feature:uploads:start
    [TestMethod]
    public void UploadMetadataCannotEnableCache()
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ENDPOINT_POLICIES_JSON"] = """{"upload.get":{"cache":"read"}}""",
                }
            )
            .Build();
        var registry = new EndpointRegistry(config);
        Assert.AreEqual(CacheMode.Off, registry.Policies[EndpointId.UploadGet].Cache);
    }

    // @feature:uploads:end

    // @feature:auth:start
    [TestMethod]
    public async Task DocumentsUserListQueryAsWireNamesWithDefaults()
    {
        await using var host = new TestHost();
        using var client = host.CreateClient();
        using var doc = JsonDocument.Parse(await client.GetStringAsync("/docs/openapi.json"));
        var parameters = doc
            .RootElement.GetProperty("paths")
            .GetProperty("/api/users")
            .GetProperty("get")
            .GetProperty("parameters")
            .EnumerateArray()
            .Where(p => p.GetProperty("in").GetString() == "query")
            .ToDictionary(p => p.GetProperty("name").GetString() ?? "", p => p.Clone());
        CollectionAssert.AreEquivalent(
            new[] { "page", "limit", "sortBy", "orderBy", "search", "fields" },
            parameters.Keys.ToArray()
        );
        foreach (var (name, parameter) in parameters)
            Assert.IsFalse(
                parameter.TryGetProperty("required", out var required) && required.GetBoolean(),
                name
            );
        Assert.AreEqual(
            1,
            parameters["page"].GetProperty("schema").GetProperty("default").GetInt32()
        );
        Assert.AreEqual(
            10,
            parameters["limit"].GetProperty("schema").GetProperty("default").GetInt32()
        );
    }

    // @feature:auth:end

    [TestMethod]
    public async Task DocumentsOnlyErrorsThePipelineCanReturn()
    {
        await using var host = new TestHost();
        using var client = host.CreateClient();
        using var doc = JsonDocument.Parse(await client.GetStringAsync("/docs/openapi.json"));
        var paths = doc.RootElement.GetProperty("paths");
        string[] Codes(string path, string method) =>
            paths
                .GetProperty(path)
                .GetProperty(method)
                .GetProperty("responses")
                .EnumerateObject()
                .Select(r => r.Name)
                .Where(code => code[0] is '4' or '5')
                .Order()
                .ToArray();
        CollectionAssert.AreEqual(new[] { "500", "503" }, Codes("/ready", "get"));
        CollectionAssert.AreEqual(new[] { "500" }, Codes("/live", "get"));
        // @feature:auth:start
        var userCodes = Codes("/api/users", "get");
        CollectionAssert.Contains(userCodes, "400");
        CollectionAssert.Contains(userCodes, "401");
        CollectionAssert.Contains(userCodes, "429");
        CollectionAssert.Contains(userCodes, "500");
        // @feature:rbac:start
        CollectionAssert.AreEqual(new[] { "400", "401", "403", "429", "500", "503" }, userCodes);
        // @feature:rbac:end
        CollectionAssert.Contains(Codes("/api/users/{id}", "get"), "404");
        CollectionAssert.DoesNotContain(Codes("/api/auth/login", "post"), "403");
        CollectionAssert.Contains(Codes("/api/auth/login", "post"), "401");
        // @feature:auth:end
    }

    // @feature:auth:start
    [TestMethod]
    public async Task UnauthorizedResponsesCarryAChallenge()
    {
        await using var host = new TestHost();
        using var client = host.CreateClient();
        using var response = await client.GetAsync("/api/auth/me");
        Assert.AreEqual(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.AreEqual("Bearer", response.Headers.WwwAuthenticate.ToString());
    }

    // The test host points at a closed port, so every query fails to connect.
    [TestMethod]
    public async Task UnreachableDatabaseIsUnavailableWithoutDetails()
    {
        if (Environment.GetEnvironmentVariable("Database__ConnectionString") is not null)
            Assert.Inconclusive("A real database is configured");
        await using var host = new TestHost();
        using var client = host.CreateClient();
        using var response = await client.PostAsJsonAsync(
            "/api/auth/login",
            new { email = "person@example.test", password = "Strong-pass-1" }
        );
        Assert.AreEqual(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<Failure>();
        Assert.AreEqual("Service unavailable", body?.Message);
    }

    [TestMethod]
    public async Task DocumentsRefreshCookieTransport()
    {
        await using var host = new TestHost();
        using var client = host.CreateClient();
        using var doc = JsonDocument.Parse(await client.GetStringAsync("/docs/openapi.json"));
        var paths = doc.RootElement.GetProperty("paths");
        foreach (
            var (path, status) in new[]
            {
                ("/api/auth/login", "200"),
                ("/api/auth/refresh", "200"),
                ("/api/auth/logout", "204"),
            }
        )
        {
            var operation = paths.GetProperty(path).GetProperty("post");
            StringAssert.Contains(operation.GetProperty("description").GetString(), "Transport");
            Assert.IsTrue(
                operation
                    .GetProperty("responses")
                    .GetProperty(status)
                    .GetProperty("headers")
                    .TryGetProperty("Set-Cookie", out _),
                path
            );
            var header = operation.TryGetProperty("parameters", out var parameters)
                ? parameters
                    .EnumerateArray()
                    .Where(p => p.GetProperty("name").GetString() == "X-Requested-With")
                    .ToArray()
                : [];
            Assert.HasCount(path == "/api/auth/login" ? 0 : 1, header, path);
            if (header.Length == 1)
                Assert.AreEqual("header", header[0].GetProperty("in").GetString());
        }
    }

    // @feature:auth:end

    [TestMethod]
    public async Task DocumentsContainAllRegistryOperationsAndRuntimeValidationEnvelopes()
    {
        await using var host = new TestHost();
        using var client = host.CreateClient();
        using var response = await client.GetAsync("/docs/openapi.json");
        var raw = await response.Content.ReadAsStringAsync();
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode, raw);
        using var doc = JsonDocument.Parse(raw);
        var schemas = doc.RootElement.GetProperty("components").GetProperty("schemas");
        // @feature:auth:start
        Assert.IsFalse(schemas.GetProperty("UserProjection").TryGetProperty("required", out _));
        Assert.IsFalse(schemas.GetProperty("UpdateUserRequest").TryGetProperty("required", out _));
        Assert.IsTrue(
            schemas
                .GetProperty("SuccessOfAuthUserResult")
                .GetProperty("required")
                .EnumerateArray()
                .Any(v => v.GetString() == "success")
        );
        var tokens = schemas.GetProperty("AuthTokensResult");
        Assert.IsTrue(
            tokens.GetProperty("required").EnumerateArray().Any(v => v.GetString() == "token")
        );
        Assert.AreEqual(
            "string",
            tokens.GetProperty("properties").GetProperty("token").GetProperty("type").GetString()
        );
        // @feature:auth:end
        // @feature:uploads:start
        var multipart = doc
            .RootElement.GetProperty("paths")
            .GetProperty("/api/upload")
            .GetProperty("post")
            .GetProperty("requestBody")
            .GetProperty("content");
        Assert.IsTrue(multipart.TryGetProperty("multipart/form-data", out var form));
        Assert.IsTrue(
            form.GetProperty("schema").GetProperty("properties").TryGetProperty("file", out _)
        );
        // @feature:uploads:end
        var ids = doc
            .RootElement.GetProperty("paths")
            .EnumerateObject()
            .SelectMany(p => p.Value.EnumerateObject())
            .Select(p => p.Value.GetProperty("operationId").GetString())
            .ToArray();
        var registry = new EndpointRegistry(new ConfigurationBuilder().Build());
        Assert.HasCount(registry.Policies.Count, ids);
        foreach (var policy in registry.Policies.Values)
            Assert.IsTrue(ids.Contains(policy.WireId), policy.WireId);
        foreach (
            var route in new[]
            {
                "/health",
                "/live",
                "/docs",
                // @feature:auth:start
                "/docs/specs/auth.json",
                // @feature:auth:end
                "/docs/specs/system.json",
            }
        )
        {
            using var result = await client.GetAsync(route);
            Assert.AreEqual(HttpStatusCode.OK, result.StatusCode, route);
        }
        // @feature:auth:start
        using var invalid = await client.PostAsJsonAsync(
            "/api/auth/register",
            new { email = "invalid", password = "x" }
        );
        Assert.AreEqual(HttpStatusCode.BadRequest, invalid.StatusCode);
        using var invalidJson = JsonDocument.Parse(await invalid.Content.ReadAsStringAsync());
        Assert.IsFalse(invalidJson.RootElement.GetProperty("success").GetBoolean());
        Assert.IsGreaterThan(0, invalidJson.RootElement.GetProperty("errors").GetArrayLength());
        using var denied = await client.GetAsync("/api/users");
        Assert.AreEqual(HttpStatusCode.Unauthorized, denied.StatusCode);
        using var deniedJson = JsonDocument.Parse(await denied.Content.ReadAsStringAsync());
        Assert.IsFalse(deniedJson.RootElement.GetProperty("success").GetBoolean());
        using var invalidToken = new HttpRequestMessage(HttpMethod.Get, "/api/users");
        invalidToken.Headers.Authorization = new("Bearer", "invalid");
        using var failed = await client.SendAsync(invalidToken);
        Assert.AreEqual(HttpStatusCode.Unauthorized, failed.StatusCode);
        // @feature:auth:end
    }

    [TestMethod]
    public async Task EnforcesPasswordMaxLengthCspAndExplicitCors()
    {
        await using var host = new TestHost();
        using var client = host.CreateClient();

        // @feature:auth:start
        using var tooLong = await client.PostAsJsonAsync(
            "/api/auth/register",
            new { email = "longpass@example.test", password = new string('a', 129) }
        );
        Assert.AreEqual(HttpStatusCode.BadRequest, tooLong.StatusCode);
        // @feature:auth:end

        using var live = await client.GetAsync("/live");
        Assert.AreEqual(
            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
            live.Headers.GetValues("Content-Security-Policy").Single()
        );

        using var docs = await client.GetAsync("/docs");
        Assert.AreEqual(
            "default-src 'self'; frame-ancestors 'none'; base-uri 'self'",
            docs.Headers.GetValues("Content-Security-Policy").Single()
        );

        using var preflight = new HttpRequestMessage(HttpMethod.Options, "/live");
        preflight.Headers.Add("Origin", "http://localhost:5173");
        preflight.Headers.Add("Access-Control-Request-Method", "GET");
        preflight.Headers.Add("Access-Control-Request-Headers", "X-Unlisted-Custom-Header");
        using var preflightRes = await client.SendAsync(preflight);
        var allowedHeaders = preflightRes.Headers.TryGetValues(
            "Access-Control-Allow-Headers",
            out var values
        )
            ? string.Join(",", values)
            : "";
        Assert.IsFalse(
            allowedHeaders.Contains("X-Unlisted-Custom-Header", StringComparison.OrdinalIgnoreCase),
            allowedHeaders
        );
        StringAssert.Contains(allowedHeaders, "Authorization");
    }

    // @feature:auth:start
    [TestMethod]
    [DataRow("replace_me_with_a_32_character_secret_1234")]
    [DataRow("example_jwt_secret_for_development_123456")]
    [DataRow("change_this_secret_before_deployment_1234")]
    public async Task RejectsPlaceholderJwtSecrets(string secret)
    {
        await using var host = new TestHost(
            new Dictionary<string, string?> { ["Jwt:Secret"] = secret }
        );
        Assert.Throws<Exception>(() => host.CreateClient());
    }

    // @feature:auth:end

    [TestMethod]
    public void UnknownPolicyAndUnsupportedRequiredGetFailStartup()
    {
        foreach (
            var raw in new[]
            {
                "{\"unknown\":{\"audit\":\"none\"}}",
                "{\"health.get\":{\"audit\":\"required\"}}",
                "{\"health.get\":{\"extra\":true}}",
                "{\"health.get\":{\"cache\":12}}",
            }
        )
        {
            var configuration = new ConfigurationBuilder()
                .AddInMemoryCollection(
                    new Dictionary<string, string?> { ["ENDPOINT_POLICIES_JSON"] = raw }
                )
                .Build();
            Assert.Throws<Exception>(() => new EndpointRegistry(configuration));
        }
    }

    [TestMethod]
    public void RegistryDefaultsMatchReferenceFixture()
    {
        using var fixture = JsonDocument.Parse(
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "express-endpoints.json"))
        );
        var registry = new EndpointRegistry(new ConfigurationBuilder().Build());
        using var extensions = JsonDocument.Parse(
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "notification-endpoints.json"))
        );
        var activeByWire = registry.Policies.Values.ToDictionary(p => p.WireId);
        foreach (
            var row in fixture
                .RootElement.GetProperty("endpoints")
                .EnumerateArray()
                .Concat(extensions.RootElement.GetProperty("endpoints").EnumerateArray())
        )
        {
            var wireId = row[0].GetString()!;
            if (!activeByWire.TryGetValue(wireId, out var expected))
                continue;
            Assert.AreEqual(row[1].GetString(), expected.Method);
            Assert.AreEqual(row[2].GetString(), expected.Path);
            Assert.AreEqual(row[3].GetString(), expected.Module);
            Assert.AreEqual(row[4].GetBoolean(), expected.Public);
            // @feature:rbac:start
            Assert.AreEqual(row[5].GetString(), expected.Permission);
            // @feature:rbac:end
            // @feature:audit:start
            Assert.AreEqual(row[6].GetString(), expected.Audit.ToString().ToLowerInvariant());
            // @feature:audit:end
            Assert.AreEqual(row[7].GetString(), expected.RateLimit.ToString().ToLowerInvariant());
            // @feature:redis:start
            Assert.AreEqual(
                wireId == "upload.get" ? "off" : row[8].GetString(),
                expected.Cache.ToString().ToLowerInvariant()
            );
            // @feature:redis:end
            Assert.AreEqual(row[9].GetInt32(), expected.Status);
        }
    }
}
