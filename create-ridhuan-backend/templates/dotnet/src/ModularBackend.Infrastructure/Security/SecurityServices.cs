// @feature:auth:start
using Microsoft.AspNetCore.Identity;
// @feature:auth:end
using Microsoft.Extensions.Logging;
using ModularBackend.Application;
// @feature:auth:start
using ModularBackend.Domain;

// @feature:auth:end

namespace ModularBackend.Infrastructure.Security;

// @feature:auth:start
public sealed class PasswordService : IPasswordService
{
    private readonly PasswordHasher<User> hasher = new();

    public string Hash(User user, string password) => hasher.HashPassword(user, password);

    public bool Verify(User user, string password) =>
        hasher.VerifyHashedPassword(user, user.PasswordHash, password)
        != PasswordVerificationResult.Failed;
}

// @feature:auth:end

public sealed class AuditFailureReporter(ILogger<AuditFailureReporter> logger)
    : IAuditFailureReporter
{
    public void Report(Exception exception, string endpointId) =>
        logger.LogWarning(
            "Optional audit failed for {EndpointId}: {ErrorType}",
            endpointId,
            exception.GetType().Name
        );
}
