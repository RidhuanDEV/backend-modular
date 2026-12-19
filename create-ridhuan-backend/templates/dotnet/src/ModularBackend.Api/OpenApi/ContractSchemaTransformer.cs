using System.Text.Json.Nodes;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
// @feature:auth:start
using ModularBackend.Api.Contracts;
// @feature:auth:end
using ModularBackend.Application;

namespace ModularBackend.Api.OpenApi;

public sealed class ContractSchemaTransformer : IOpenApiSchemaTransformer
{
    public Task TransformAsync(
        OpenApiSchema schema,
        OpenApiSchemaTransformerContext context,
        CancellationToken ct
    )
    {
        var type = context.JsonTypeInfo.Type;
        if (
            type == typeof(Failure)
            || type.IsGenericType && type.GetGenericTypeDefinition() == typeof(Success<>)
        )
        {
            schema.Required ??= new HashSet<string>();
            schema.Required.Add("success");
            if (
                schema.Properties?.TryGetValue("success", out var property) == true
                && property is OpenApiSchema success
            )
                success.Enum = [JsonValue.Create(type != typeof(Failure))];
        }
        // @feature:auth:start
        // The shared token name is derived from AccessToken, so the generator misses that it is always set.
        if (
            type == typeof(AuthTokensResult)
            && schema.Properties?.TryGetValue("token", out var shared) == true
            && shared is OpenApiSchema token
        )
        {
            schema.Required ??= new HashSet<string>();
            schema.Required.Add("token");
            token.Type &= ~JsonSchemaType.Null;
        }
        if (
            type == typeof(UpdateUserRequest)
            // @feature:rbac:start
            || type == typeof(UpdateRoleRequest)
            || type == typeof(UpdatePermissionRequest)
        // @feature:rbac:end
        )
            foreach (
                var property in schema.Properties?.Values.OfType<OpenApiSchema>()
                    ?? Enumerable.Empty<OpenApiSchema>()
            )
                property.Type &= ~JsonSchemaType.Null;
        // @feature:auth:end
        return Task.CompletedTask;
    }
}
