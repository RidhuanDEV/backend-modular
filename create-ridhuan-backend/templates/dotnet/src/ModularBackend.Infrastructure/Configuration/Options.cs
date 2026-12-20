using System.ComponentModel.DataAnnotations;

namespace ModularBackend.Infrastructure.Configuration;

public sealed class DatabaseOptions
{
    [AllowedValues("postgresql", "mysql")]
    public string Provider { get; set; } = "postgresql";

    [Required]
    public string ConnectionString { get; set; } = "";
}

// @feature:auth:start
public sealed class JwtOptions
{
    [Required, MinLength(32)]
    public string Secret { get; set; } = "";

    [Required]
    public string Issuer { get; set; } = "modular-net";

    [Required]
    public string Audience { get; set; } = "modular-net-clients";
}

public sealed class RefreshTokenOptions
{
    [Range(1, 3650)]
    public int IdleDays { get; set; } = 30;

    [Range(1, 3650)]
    public int AbsoluteDays { get; set; } = 90;
}

// @feature:auth:end

// @feature:redis:start
public sealed class CacheOptions
{
    public bool Enabled { get; set; }
    public string Prefix { get; set; } = "modular-net:v1";

    [Range(1, 3600)]
    public int TtlSeconds { get; set; } = 60;

    /// <summary>Upper bound for stale access if clearing the cache fails after a change.</summary>
    [Range(1, 300)]
    public int AccessTtlSeconds { get; set; } = 60;
}

public sealed class RedisOptions
{
    public string ConnectionString { get; set; } = "";
}

// @feature:redis:end

public sealed class RateOptions
{
    [Required]
    public string Prefix { get; set; } = "modular-net:v1";
    public string Store { get; set; } = "memory";

    [Range(1, 1000)]
    public int InstanceCount { get; set; } = 1;
    public RateWindow Auth { get; set; } = new() { Max = 20 };
    public RateWindow Public { get; set; } = new() { Max = 100 };
    public RateWindow Internal { get; set; } = new() { Max = 200 };
}

public sealed class RateWindow
{
    public int Max { get; set; } = 100;
    public int WindowMs { get; set; } = 60000;
}

// @feature:uploads:start
public sealed class UploadOptions
{
    public bool Enabled { get; set; } = true;
    public string Storage { get; set; } = "local";
    public string LocalRoot { get; set; } = "uploads";

    [Range(1, 104857600)]
    public long MaxBytes { get; set; } = 10485760;
    public string[] AllowedMime { get; set; } = ["image/png", "image/jpeg", "application/pdf"];
    public string Endpoint { get; set; } = "";
    public string Region { get; set; } = "us-east-1";
    public string Bucket { get; set; } = "";
    public bool ForcePathStyle { get; set; } = true;
    public string AccessKey { get; set; } = "";
    public string SecretKey { get; set; } = "";

    [Range(1, 8760)]
    public int OrphanGraceHours { get; set; } = 24;
}

// @feature:uploads:end

public sealed class CorsOptions
{
    public string[] Origins { get; set; } = [];
}

// @feature:otel:start
public sealed class TelemetryOptions
{
    public bool Enabled { get; set; }
    public string Endpoint { get; set; } = "http://localhost:4317";
    public string ServiceName { get; set; } = "modular-net";
    public string Protocol { get; set; } = "grpc";
}

// @feature:otel:end

// @feature:email-worker:start
public sealed class SmtpOptions
{
    public bool Enabled { get; set; }
    public string Host { get; set; } = "";

    [Range(1, 65535)]
    public int Port { get; set; } = 587;
    public bool Secure { get; set; }
    public string User { get; set; } = "";
    public string Password { get; set; } = "";
    public string From { get; set; } = "";
    public string Allowlist { get; set; } = "";
}

public sealed class WorkerOptions
{
    [Range(1, 16)]
    public int Concurrency { get; set; } = 2;

    [Range(1, 300)]
    public int PollSeconds { get; set; } = 3;

    [Range(30, 3600)]
    public int LeaseSeconds { get; set; } = 60;

    [Range(1, 1800)]
    public int RenewSeconds { get; set; } = 20;

    [Range(1, 5)]
    public int MaxAttempts { get; set; } = 5;
}

// @feature:email-worker:end

public sealed class CleanupOptions
{
    [Range(1, 5000)]
    public int BatchSize { get; set; } = 500;

    [Range(1, 3650)]
    public int SessionDays { get; set; } = 30;

    [Range(1, 3650)]
    public int OutboxDays { get; set; } = 30;
    public bool AuditEnabled { get; set; }

    [Range(1, 36500)]
    public int AuditDays { get; set; } = 365;
}
