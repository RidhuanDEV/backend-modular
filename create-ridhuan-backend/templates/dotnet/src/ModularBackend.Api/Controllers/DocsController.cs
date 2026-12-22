using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
using ModularBackend.Api.Endpoints;
using ModularBackend.Application;

namespace ModularBackend.Api.Controllers;

[ApiController]
public sealed class DocsController(IServiceProvider services) : ControllerBase
{
    [
        HttpGet("docs"),
        Endpoint(EndpointId.DocsUi),
        EndpointSummary("API documentation"),
        Produces("text/html"),
        ProducesResponseType(200)
    ]
    public ContentResult Index() =>
        Content(
            "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Modular .NET API</title><h1>API specifications</h1><p><a href=\"/docs/openapi.json\">All modules</a></p>"
                + string.Join(
                    "",
                    Modules.Select(m => $"<p><a href=\"/docs/specs/{m}.json\">{m}</a></p>")
                )
                + "</html>",
            "text/html"
        );

    [
        HttpGet("docs/openapi.json"),
        Endpoint(EndpointId.DocsSpec),
        EndpointSummary("OpenAPI specification"),
        Produces("application/json"),
        ProducesResponseType(200)
    ]
    public Task<ContentResult> All(CancellationToken ct) => Specification("v1", ct);

    // One list for the index page and the allowlist, matching the OpenAPI documents registered at startup.
    private static readonly string[] Modules =
    [
        // @feature:auth:start
        "auth",
        "user",
        // @feature:auth:end
        // @feature:rbac:start
        "roles",
        "permissions",
        // @feature:rbac:end
        // @feature:uploads:start
        "upload",
        // @feature:uploads:end
        // @feature:notifications:start
        "notifications",
        // @feature:notifications:end
        "system",
        "docs",
    ];

    [
        HttpGet("docs/specs/{module}.json"),
        Endpoint(EndpointId.DocsModuleSpec),
        EndpointSummary("Module specification"),
        Produces("application/json"),
        ProducesResponseType(200)
    ]
    public Task<ContentResult> Module(string module, CancellationToken ct)
    {
        if (!Modules.Contains(module, StringComparer.Ordinal))
            throw new ApiException(404, "Module not found");
        return Specification(module, ct);
    }

    private async Task<ContentResult> Specification(string name, CancellationToken ct)
    {
        var provider = services.GetRequiredKeyedService<IOpenApiDocumentProvider>(name);
        var document = await provider.GetOpenApiDocumentAsync(ct);
        using var writer = new StringWriter(System.Globalization.CultureInfo.InvariantCulture);
        await document.SerializeAsync(
            new OpenApiJsonWriter(writer),
            OpenApiSpecVersion.OpenApi3_1,
            ct
        );
        return Content(writer.ToString(), "application/json");
    }
}
