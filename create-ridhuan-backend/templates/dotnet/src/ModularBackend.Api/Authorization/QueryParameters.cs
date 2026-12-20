using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace ModularBackend.Api.Authorization;

/// <summary>Model binding ignores query parameters that no action declares. This refuses them.</summary>
internal static class QueryParameters
{
    public static string? Problem(ActionExecutingContext context)
    {
        var query = context.HttpContext.Request.Query;
        if (query.Count == 0 || !context.HttpContext.Request.Path.StartsWithSegments("/api"))
            return null;
        var declared = context
            .ActionDescriptor.Parameters.Where(parameter =>
                parameter.BindingInfo?.BindingSource == BindingSource.Query
            )
            .SelectMany(Names)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var (name, values) in query)
        {
            if (!declared.Contains(name))
                return "Unknown query parameter: " + name;
            if (values.Count != 1)
                return "Repeated query parameter: " + name;
        }
        return null;
    }

    private static IEnumerable<string> Names(ParameterDescriptor parameter)
    {
        var type = Nullable.GetUnderlyingType(parameter.ParameterType) ?? parameter.ParameterType;
        // Records such as UserQuery bind one query parameter per property.
        return type.Namespace == nameof(System)
            ? [parameter.Name]
            : type.GetProperties().Select(property => property.Name);
    }
}
