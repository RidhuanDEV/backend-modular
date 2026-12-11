# Installed dependencies

.NET 10 LTS SDK 10.0.405/runtime 10.0.16, verified against [release metadata](https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json). The Docker runtime image uses ASP.NET Core 10.0.16. All package restore sources restricted to nuget.org. No substitute library implementations. Versions from Directory.Packages.props; transitive graph from per-project packages.lock.json.

| Package | Version | Publisher | License from installed nuspec | Source |
| --- | --- | --- | --- | --- |
| Microsoft.EntityFrameworkCore | 10.0.15 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.EntityFrameworkCore/10.0.15) |
| Microsoft.EntityFrameworkCore.Relational | 10.0.15 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.EntityFrameworkCore.Relational/10.0.15) |
| AWSSDK.S3 | 4.1.4 | AWS | Apache-2.0 | [NuGet metadata](https://www.nuget.org/packages/AWSSDK.S3/4.1.4) |
| MailKit | 4.18.2 | Jeffrey Stedfast / .NET Foundation contributors | MIT | [NuGet metadata](https://www.nuget.org/packages/MailKit/4.18.2) |
| Microsoft.Bcl.Cryptography | 10.0.16 (transitive pin) | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.Bcl.Cryptography/10.0.16) |
| System.Security.Cryptography.Pkcs | 10.0.15 (pinned) | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/System.Security.Cryptography.Pkcs/10.0.15) |
| MSTest | 4.5.3 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/MSTest/4.5.3) |
| Microsoft.AspNetCore.Authentication.JwtBearer | 10.0.15 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.AspNetCore.Authentication.JwtBearer/10.0.15) |
| Microsoft.AspNetCore.Mvc.Testing | 10.0.15 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.AspNetCore.Mvc.Testing/10.0.15) |
| Microsoft.AspNetCore.OpenApi | 10.0.15 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.AspNetCore.OpenApi/10.0.15) |
| Microsoft.EntityFrameworkCore.Design | 10.0.15 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.EntityFrameworkCore.Design/10.0.15) |
| Microsoft.Extensions.Caching.StackExchangeRedis | 10.0.15 | Microsoft | MIT | [NuGet metadata](https://www.nuget.org/packages/Microsoft.Extensions.Caching.StackExchangeRedis/10.0.15) |
| Npgsql.EntityFrameworkCore.PostgreSQL | 10.0.4 | Npgsql project | PostgreSQL | [NuGet metadata](https://www.nuget.org/packages/Npgsql.EntityFrameworkCore.PostgreSQL/10.0.4) |
| OpenTelemetry.Exporter.OpenTelemetryProtocol | 1.21.0 | OpenTelemetry project | Apache-2.0 | [NuGet metadata](https://www.nuget.org/packages/OpenTelemetry.Exporter.OpenTelemetryProtocol/1.21.0) |
| OpenTelemetry.Extensions.Hosting | 1.21.0 | OpenTelemetry project | Apache-2.0 | [NuGet metadata](https://www.nuget.org/packages/OpenTelemetry.Extensions.Hosting/1.21.0) |
| OpenTelemetry.Instrumentation.AspNetCore | 1.21.0 | OpenTelemetry project | Apache-2.0 | [NuGet metadata](https://www.nuget.org/packages/OpenTelemetry.Instrumentation.AspNetCore/1.21.0) |
| OpenTelemetry.Instrumentation.Http | 1.21.0 | OpenTelemetry project | Apache-2.0 | [NuGet metadata](https://www.nuget.org/packages/OpenTelemetry.Instrumentation.Http/1.21.0) |

Framework ASP.NET Core supplies Controllers, routing, validation, configuration/options, Identity password hashing, policy authorization, ILogger JSON, multipart and memory rate limiting. These require the Microsoft shared framework, not handwritten replacement libraries. EF Core/Npgsql own database access and migrations; Microsoft JwtBearer/IdentityModel own token handling. AWS SDK owns S3 requests/signing; StackExchange.Redis is the publisher-maintained client used by the Microsoft Redis package. Redis Lua is application atomic limiter policy, not a replacement Redis client. Microsoft OpenAPI supplies schema generation. MSTest/Mvc.Testing supply test runner and real host testing. Official OpenTelemetry supplies optional OTLP instrumentation/export.

Npgsql, AWS, Redis and OpenTelemetry are not Microsoft packages. StackExchange.Redis transitive publisher/license metadata should be checked with locked graph on updates. `System.Security.Cryptography.Pkcs` 10.0.15 (Microsoft, MIT) is pinned directly in Infrastructure to lock the patched version. MimeKit 4.18.2 requests 10.0.13. `dotnet list package --vulnerable --include-transitive` is the current NuGet advisory audit gate; it does not replace source/security review. No preview, floating production versions, MediatR, AutoMapper, FluentValidation, or generic repository framework.

Build-time OpenAPI additionally installs Microsoft.Extensions.ApiDescription.Server 10.0.15 (Microsoft, MIT): [NuGet](https://www.nuget.org/packages/Microsoft.Extensions.ApiDescription.Server/10.0.15). Template packaging suppresses only NU5110/NU5111: content/scripts are copied source, deliberately not NuGet installation hooks. No runtime/compiler warning is suppressed.

## MySQL provider

Official Oracle/MySQL `MySql.EntityFrameworkCore` 10.0.12 with `MySql.Data` 26.10.0 supports EF Core 10. Installed nuspec license: `GPL-2.0-only WITH Universal-FOSS-exception-1.0`, acceptance required. Review these terms for your distribution. [Provider metadata](https://www.nuget.org/packages/MySql.EntityFrameworkCore/10.0.12). The provider has separate EF context/migrations; UUIDs use varchar(36), JSON uses MySQL JSON and UTC values use datetime(6). External databases should use `SslMode=VerifyFull` with a trusted CA. Local Compose uses `Preferred`; never use disabled certificate verification as a production fix.

## Development formatting

[CSharpier 1.3.0](https://www.nuget.org/packages/CSharpier/1.3.0) is pinned as a local tool in `dotnet-tools.json`. Restore with `dotnet tool restore --tool-manifest dotnet-tools.json`; configuration targets 100 columns and excludes generated files and released migrations. It formats layout without replacing Roslyn analyzers or nullable checks.
