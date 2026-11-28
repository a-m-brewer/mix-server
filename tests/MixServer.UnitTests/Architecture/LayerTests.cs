using System.Text.RegularExpressions;
using ArchUnitNET.xUnitV3;
using static ArchUnitNET.Fluent.ArchRuleDefinition;
using static MixServer.UnitTests.Architecture.MixServerArchitecture;

namespace MixServer.UnitTests.Architecture;

// Allowed today (csproj references and code): Domain -> nothing of ours; Infrastructure -> Domain;
// Application -> Domain and Infrastructure (handlers use ICurrentUserRepository, DbUser, IJwtService, ...);
// the host -> everything. Application -> Infrastructure is therefore not checked.
public class LayerTests
{
    [Fact]
    public void domain_does_not_depend_on_any_other_layer()
    {
        // Arrange
        var rule = Types().That().Are(DomainLayer).Should()
            .NotDependOnAny(ApplicationLayer).AndShould().NotDependOnAny(InfrastructureLayer).AndShould().NotDependOnAny(HostLayer)
            .Because("the domain is the core every other layer builds on");

        // Act & Assert
        rule.Check(Production);
    }

    [Fact]
    public void application_does_not_depend_on_the_host()
    {
        // Arrange
        var rule = Types().That().Are(ApplicationLayer).Should().NotDependOnAny(HostLayer)
            .Because("controllers and SignalR call into the application, never the other way round");

        // Act & Assert
        rule.Check(Production);
    }

    [Fact]
    public void infrastructure_does_not_depend_on_application_or_the_host()
    {
        // Arrange
        var rule = Types().That().Are(InfrastructureLayer).Should()
            .NotDependOnAny(ApplicationLayer).AndShould().NotDependOnAny(HostLayer)
            .Because("infrastructure implements domain abstractions only");

        // Act & Assert
        rule.Check(Production);
    }

    [Theory]
    [MemberData(nameof(Layers))]
    public void types_live_under_their_assembly_root_namespace(string assemblyName)
    {
        // Arrange
        var assembly = new[] { DomainAssembly, ApplicationAssembly, InfrastructureAssembly, HostAssembly }
            .Single(a => a.GetName().Name == assemblyName);
        var rule = Types().That().ResideInAssembly(assembly)
            // Exception: top-level statements put the host's Program in the global namespace.
            .And().AreNot(typeof(Program))
            // Exception: dotnet test --coverage instruments each assembly with a tracker type.
            .And().DoNotResideInNamespaceMatching(@"^Microsoft\.CodeCoverage\.")
            .Should().ResideInNamespaceMatching($@"^{Regex.Escape(assemblyName)}(\..+)?$");

        // Act & Assert
        rule.Check(Production);
    }

    public static TheoryData<string> Layers() =>
        new(new[] { DomainAssembly, ApplicationAssembly, InfrastructureAssembly, HostAssembly }
            .Select(a => a.GetName().Name!));
}
