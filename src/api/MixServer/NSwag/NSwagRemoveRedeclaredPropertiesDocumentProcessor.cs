using NJsonSchema;
using NSwag.Generation.Processors;
using NSwag.Generation.Processors.Contexts;

namespace MixServer.NSwag;

/// <summary>
/// Removes properties that a derived schema redeclares from one of its base schemas
/// (e.g. ValidationProblemDetails.Errors hiding HttpValidationProblemDetails.Errors).
/// NSwag 14.7 no longer emits the TypeScript <c>override</c> modifier for such properties,
/// which breaks the client build under <c>noImplicitOverride</c>. The derived TypeScript
/// class still gets the property from its base class.
/// </summary>
public class NSwagRemoveRedeclaredPropertiesDocumentProcessor : IDocumentProcessor
{
    public void Process(DocumentProcessorContext context)
    {
        foreach (var schema in context.Document.Definitions.Values)
        {
            var baseSchema = schema.InheritedSchema?.ActualSchema;
            if (baseSchema is null)
            {
                continue;
            }

            var basePropertyNames = baseSchema.ActualProperties.Keys.ToHashSet();

            foreach (var ownSchema in schema.AllOf.Where(s => !s.HasReference).Append(schema))
            {
                foreach (var name in ownSchema.Properties.Keys.Where(basePropertyNames.Contains).ToList())
                {
                    ownSchema.Properties.Remove(name);
                    ownSchema.RequiredProperties.Remove(name);
                }
            }
        }
    }
}
