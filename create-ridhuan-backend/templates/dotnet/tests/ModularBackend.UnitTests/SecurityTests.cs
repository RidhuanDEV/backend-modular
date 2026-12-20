// @feature:notifications:start
using System.Text.Json;
using System.Text.Json.Serialization;
// @feature:notifications:end
using Microsoft.Extensions.Configuration;
// @feature:auth || email-worker:start
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
// @feature:auth || email-worker:end
// @feature:email-worker:start
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
// @feature:email-worker:end
// @feature:notifications:start
using ModularBackend.Api.Controllers;
// @feature:notifications:end
// @feature:auth:start
using ModularBackend.Api.Endpoints;
// @feature:auth:end
using ModularBackend.Application;
// @feature:auth:start
using ModularBackend.Domain;
// @feature:auth:end
// @feature:email-worker:start
using ModularBackend.Infrastructure.Configuration;
using ModularBackend.Infrastructure.Mail;
// @feature:email-worker:end
using ModularBackend.Infrastructure.Persistence;
// @feature:auth:start
using ModularBackend.Infrastructure.Security;

// @feature:auth:end

namespace ModularBackend.UnitTests;

[TestClass]
public sealed class SecurityTests
{
    [TestMethod]
    [DataRow("mysql", 32, 64, true)]
    [DataRow("mysql", 33, 64, false)]
    [DataRow("mysql", 32, 65, false)]
    [DataRow("postgresql", 63, 63, true)]
    [DataRow("postgresql", 64, 63, false)]
    [DataRow("postgresql", 63, 64, false)]
    public void ProviderIdentifierLimitsAreIndependent(
        string provider,
        int userLength,
        int databaseLength,
        bool accepted
    )
    {
        var connection =
            $"{(provider == "mysql" ? "Server" : "Host")}=localhost;Database={new string('d', databaseLength)};{(provider == "mysql" ? "User ID" : "Username")}={new string('u', userLength)};Password=fixture";
        Assert.AreEqual(accepted, DatabaseProvider.IsValid(provider, connection));
    }

    // @feature:auth:start
    [TestMethod]
    public void OfficialIdentityHashVerifiesAndRejectsWrongPassword()
    {
        var user = new User { Email = "person@example.test", PasswordHash = "" };
        var service = new PasswordService();
        user.PasswordHash = service.Hash(user, "test-password");
        Assert.IsTrue(service.Verify(user, "test-password"));
        Assert.IsFalse(service.Verify(user, "wrong-password"));
    }

    // @feature:auth:end

    // @feature:auth:start
    [TestMethod]
    public void SharedTokenNameFollowsTheAccessToken()
    {
        var pair = new AuthTokensResult("access", "refresh", "Bearer", 900);
        Assert.AreEqual("access", pair.Token);
        Assert.AreEqual("next", (pair with { AccessToken = "next" }).Token);
    }

    // @feature:auth:end

    // @feature:notifications:start
    [TestMethod]
    public void UnreadNotificationsKeepANullReadTime()
    {
        var item = new NotificationResult(
            Guid.Empty,
            Guid.Empty,
            "t",
            "b",
            "NOT_REQUESTED",
            null,
            DateTimeOffset.UnixEpoch
        );
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        };
        var json = JsonSerializer.Serialize(item, options);
        Assert.IsTrue(json.Contains("\"readAt\":null", StringComparison.Ordinal), json);
    }

    // @feature:notifications:end

    // @feature:audit:start
    [TestMethod]
    public void AuditRedactsNestedCredentials()
    {
        var json = AuditRedactor.Redact(
            "{\"email\":\"a\",\"nested\":{\"PasswordHash\":\"sensitive\",\"accessToken\":\"secret\"}}"
        );
        Assert.IsNotNull(json);
        Assert.IsFalse(json.Contains("sensitive", StringComparison.Ordinal));
        Assert.IsFalse(json.Contains("secret", StringComparison.Ordinal));
        Assert.IsTrue(json.Contains("email", StringComparison.Ordinal));
    }

    // @feature:audit:end

    [TestMethod]
    public void InstantRequiresOffsetAndHandlesIanaDst()
    {
        Assert.ThrowsExactly<ApiException>(() => TimeContracts.ParseInstant("2026-09-26T12:00:00"));
        var utc = TimeContracts.ParseInstant("2026-09-26T19:00:00+07:00");
        Assert.AreEqual(TimeSpan.Zero, utc.Offset);
        Assert.AreEqual(12, utc.Hour);
        Assert.AreEqual(TimeSpan.FromHours(7), TimeContracts.InZone(utc, "Asia/Jakarta").Offset);
        Assert.AreEqual(TimeSpan.FromHours(8), TimeContracts.InZone(utc, "Asia/Makassar").Offset);
        Assert.AreEqual(TimeSpan.FromHours(9), TimeContracts.InZone(utc, "Asia/Jayapura").Offset);
        Assert.AreEqual(
            TimeSpan.FromHours(-5),
            TimeContracts
                .InZone(TimeContracts.ParseInstant("2026-01-01T00:00:00Z"), "America/New_York")
                .Offset
        );
        Assert.AreEqual(
            TimeSpan.FromHours(-4),
            TimeContracts
                .InZone(TimeContracts.ParseInstant("2026-07-01T00:00:00Z"), "America/New_York")
                .Offset
        );
    }

    // @feature:uploads:start
    [TestMethod]
    public void UploadRejectsForgedContentTypes()
    {
        Assert.IsFalse(UploadService.ValidSignature("hello"u8, "image/png"));
        Assert.IsTrue(UploadService.ValidSignature("%PDF-test"u8, "application/pdf"));
    }

    // @feature:uploads:end

    // @feature:notifications:start
    [TestMethod]
    public void SseStreamLimiterEnforcesPerUserAndGlobalCaps()
    {
        var limiter = new NotificationStreamLimiter();
        var userA = Guid.NewGuid();
        for (var i = 0; i < NotificationStreamLimiter.MaxPerUser; i++)
            Assert.IsTrue(limiter.TryAcquire(userA, out _));
        Assert.IsFalse(limiter.TryAcquire(userA, out var userStatus));
        Assert.AreEqual(429, userStatus);

        limiter.Release(userA);
        Assert.IsTrue(limiter.TryAcquire(userA, out _));

        var remaining = NotificationStreamLimiter.MaxGlobal - NotificationStreamLimiter.MaxPerUser;
        for (var i = 0; i < remaining; i++)
            Assert.IsTrue(limiter.TryAcquire(Guid.NewGuid(), out _));

        Assert.IsFalse(limiter.TryAcquire(Guid.NewGuid(), out var globalStatus));
        Assert.AreEqual(503, globalStatus);
    }

    // @feature:notifications:end

    // @feature:auth:start
    [TestMethod]
    public void RefreshCookiesDeriveMaxAgeAndRequireSecureInProduction()
    {
        var dev = new StubEnvironment("Development");
        var prod = new StubEnvironment("Production");
        var cfg = new ConfigurationBuilder()
            .AddInMemoryCollection(
                new Dictionary<string, string?> { ["RefreshToken:IdleDays"] = "14" }
            )
            .Build();
        var cookies = new RefreshCookies(cfg, dev);
        Assert.AreEqual(TimeSpan.FromDays(14), cookies.MaxAge);

        var insecureProdCfg = new ConfigurationBuilder()
            .AddInMemoryCollection(
                new Dictionary<string, string?> { ["RefreshCookie:Secure"] = "false" }
            )
            .Build();
        Assert.ThrowsExactly<InvalidOperationException>(() =>
            new RefreshCookies(insecureProdCfg, prod)
        );
    }

    // @feature:auth:end

    // @feature:email-worker:start
    [TestMethod]
    public async Task SmtpSenderRejectsCrlfAndSuppressesNonProdExternalRecipients()
    {
        var sender = new SmtpNotificationSender(
            Options.Create(
                new SmtpOptions
                {
                    Enabled = true,
                    Host = "smtp.external.invalid",
                    From = "sender@example.test",
                }
            ),
            new StubEnvironment("Development"),
            NullLogger<SmtpNotificationSender>.Instance
        );
        await Assert.ThrowsExactlyAsync<ArgumentException>(() =>
            sender.SendAsync(
                "recipient@example.test",
                "Bad\r\nBcc: evil@example.test",
                "Body",
                CancellationToken.None
            )
        );
        // Non-production external recipient is suppressed without attempting network connect.
        await sender.SendAsync("real.user@gmail.com", "Hello", "Body", CancellationToken.None);
    }

    // @feature:email-worker:end

    // @feature:auth || email-worker:start
    private sealed class StubEnvironment(string environmentName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = environmentName;
        public string ApplicationName { get; set; } = "Test";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
    // @feature:auth || email-worker:end
}
