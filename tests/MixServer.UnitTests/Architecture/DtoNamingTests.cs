using ArchUnitNET.xUnitV3;
using static ArchUnitNET.Fluent.ArchRuleDefinition;
using static MixServer.UnitTests.Architecture.MixServerArchitecture;

namespace MixServer.UnitTests.Architecture;

// Transfer types elsewhere are also named *Command, *Query and *Response next to their handler, so the
// converse (every *Dto lives in a Dtos namespace) is not true and not checked.
public class DtoNamingTests
{
    [Fact]
    public void types_in_dtos_namespaces_end_with_dto()
    {
        // Arrange
        var rule = Types().That().ResideInNamespaceMatching(@"\.Dtos(\..+)?$").Should().HaveNameEndingWith("Dto");

        // Act & Assert
        rule.Check(Production);
    }

    [Fact]
    public void signalr_events_end_with_dto()
    {
        // Arrange
        var rule = Types().That().ResideInNamespace("MixServer.SignalR.Events").Should().HaveNameEndingWith("Dto");

        // Act & Assert
        rule.Check(Production);
    }
}
