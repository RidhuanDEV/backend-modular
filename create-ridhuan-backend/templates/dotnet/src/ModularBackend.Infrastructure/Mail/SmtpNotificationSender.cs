using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MimeKit;
using ModularBackend.Application;
using ModularBackend.Infrastructure.Configuration;

namespace ModularBackend.Infrastructure.Mail;

public sealed class SmtpNotificationSender(
    IOptions<SmtpOptions> options,
    IHostEnvironment environment,
    ILogger<SmtpNotificationSender> logger
) : INotificationMailSender
{
    private static readonly char[] ForbiddenHeaderChars = ['\r', '\n', '\0'];
    private static readonly HashSet<string> LocalSinks = new(StringComparer.OrdinalIgnoreCase)
    {
        "localhost",
        "127.0.0.1",
        "::1",
        "mailhog",
        "mailpit",
        "mailcatcher",
    };
    private static readonly HashSet<string> SafeTestDomains = new(StringComparer.OrdinalIgnoreCase)
    {
        "example.com",
        "example.org",
        "example.net",
    };
    private static readonly string[] SafeTestSuffixes =
    [
        ".test",
        ".example",
        ".invalid",
        ".localhost",
    ];

    public bool Enabled => options.Value.Enabled;

    private static void RejectHeaderInjection(string field, string value)
    {
        if (value.IndexOfAny(ForbiddenHeaderChars) >= 0)
            throw new ArgumentException($"Invalid characters in email {field}", field);
    }

    private static bool NonProdRecipientAllowed(SmtpOptions cfg, string recipient)
    {
        if (LocalSinks.Contains(cfg.Host.Trim()))
            return true;
        var normalized = recipient.Trim().ToLowerInvariant();
        var at = normalized.LastIndexOf('@');
        var domain = at >= 0 ? normalized[(at + 1)..] : "";
        if (
            SafeTestDomains.Contains(domain)
            || SafeTestSuffixes.Any(s => domain.EndsWith(s, StringComparison.Ordinal))
        )
            return true;
        foreach (var raw in cfg.Allowlist.Split(',', StringSplitOptions.RemoveEmptyEntries))
        {
            var entry = raw.Trim().ToLowerInvariant();
            if (entry.Length == 0)
                continue;
            if (entry.StartsWith('@'))
            {
                if (domain == entry[1..])
                    return true;
            }
            else if (normalized == entry)
                return true;
        }
        return false;
    }

    public async Task SendAsync(string recipient, string subject, string body, CancellationToken ct)
    {
        if (!Enabled)
            throw new InvalidOperationException("SMTP is disabled");
        RejectHeaderInjection("from", options.Value.From);
        RejectHeaderInjection("recipient", recipient);
        RejectHeaderInjection("subject", subject);
        if (!environment.IsProduction() && !NonProdRecipientAllowed(options.Value, recipient))
        {
            logger.LogWarning("Email suppressed by non-production sink guard");
            return;
        }
        var message = new MimeMessage();
        message.From.Add(MailboxAddress.Parse(options.Value.From));
        message.To.Add(MailboxAddress.Parse(recipient));
        message.Subject = subject;
        message.Body = new TextPart("plain") { Text = body };
        using var client = new SmtpClient();
        await client.ConnectAsync(
            options.Value.Host,
            options.Value.Port,
            options.Value.Secure ? SecureSocketOptions.SslOnConnect : SecureSocketOptions.StartTls,
            ct
        );
        if (options.Value.User.Length > 0)
            await client.AuthenticateAsync(options.Value.User, options.Value.Password, ct);
        await client.SendAsync(message, ct);
        await client.DisconnectAsync(true, ct);
    }
}
