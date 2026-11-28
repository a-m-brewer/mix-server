using System.Reflection;
using Namotion.Reflection;
using NJsonSchema.Generation;

namespace MixServer.NSwag;

/// <summary>
/// NSwag 14.7 marks C# <c>required</c> members as required in the schema even when they are
/// nullable (e.g. <c>required Guid? CurrentQueuePosition</c>), without emitting any nullability.
/// The TypeScript generator then treats them as non-null and instantiates object-typed ones
/// in constructors, which recurses for self-referencing types such as
/// FileExplorerFolderNodeResponse.Parent. Removing nullable members from the required list
/// restores the optional (<c>T | undefined</c>) properties the client was generated with before.
/// </summary>
public class NSwagNullableNotRequiredSchemaProcessor : ISchemaProcessor
{
    public void Process(SchemaProcessorContext context)
    {
        var nullablePropertyNames = context.ContextualType.Type
            .GetProperties(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(p => p.ToContextualProperty().Nullability == Nullability.Nullable)
            .Select(p => p.Name)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        if (nullablePropertyNames.Count == 0)
        {
            return;
        }

        foreach (var schema in context.Schema.AllOf.Where(s => !s.HasReference).Append(context.Schema))
        {
            foreach (var name in schema.RequiredProperties.Where(nullablePropertyNames.Contains).ToList())
            {
                schema.RequiredProperties.Remove(name);
            }
        }
    }
}
