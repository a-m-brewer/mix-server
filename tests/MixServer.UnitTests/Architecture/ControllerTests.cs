using System.Reflection;
using ArchUnitNET.xUnitV3;
using Microsoft.AspNetCore.Mvc;
using MixServer.Controllers;
using MixServer.Domain.Interfaces;
using static ArchUnitNET.Fluent.ArchRuleDefinition;
using static MixServer.UnitTests.Architecture.MixServerArchitecture;

namespace MixServer.UnitTests.Architecture;

public class ControllerTests
{
    private static readonly Type[] Controllers = HostAssembly.GetTypes()
        .Where(t => t is { IsClass: true, IsAbstract: false } && typeof(ControllerBase).IsAssignableFrom(t))
        .ToArray();

    [Fact]
    public void controllers_live_in_the_controllers_namespace_and_end_with_controller()
    {
        // Arrange
        var rule = Classes().That().AreAssignableTo(typeof(ControllerBase)).Should()
            .ResideInNamespace("MixServer.Controllers").AndShould().HaveNameEndingWith("Controller");

        // Act & Assert
        rule.Check(Production);
    }

    [Fact]
    public void controllers_only_take_command_and_query_handlers()
    {
        // Arrange
        Controllers.ShouldNotBeEmpty();

        // Act
        var otherDependencies = Controllers
            .SelectMany(c => c.GetConstructors().SelectMany(ctor => ctor.GetParameters())
                .Where(p => !typeof(IHandler).IsAssignableFrom(p.ParameterType))
                .Select(p => $"{c.Name}({p.ParameterType.Name} {p.Name})"))
            .ToList();

        // Assert
        otherDependencies.ShouldBeEmpty(
            "controllers stay thin: inject ICommandHandler<>/IQueryHandler<> (anything implementing IHandler), not services");
    }

    [Fact]
    public void controllers_do_not_depend_on_infrastructure()
    {
        // Arrange
        var rule = Classes().That().AreAssignableTo(typeof(ControllerBase)).Should().NotDependOnAny(InfrastructureLayer)
            .Because("repositories, EF and identity services belong behind a handler");

        // Act & Assert
        rule.Check(Production);
    }

    [Fact]
    public void controllers_route_to_api_controller()
    {
        // Act
        var wrongRoutes = Controllers
            .Where(c => c.GetCustomAttribute<RouteAttribute>()?.Template != "api/[controller]")
            .Select(c => c.Name)
            .ToList();

        // Assert
        wrongRoutes.ShouldBeEmpty("controllers are [Route(\"api/[controller]\")]");
    }

    [Fact]
    public void controllers_are_api_controllers()
    {
        // Arrange
        // Exception: StreamController serves range-processed files, and [ApiController] would turn a bad
        // StreamSecurityParametersDto binding into an automatic 400; adding it is a behaviour change.
        Type[] allowList = [typeof(StreamController)];

        // Act
        var missing = Controllers
            .Except(allowList)
            .Where(c => c.GetCustomAttribute<ApiControllerAttribute>() is null)
            .Select(c => c.Name)
            .ToList();

        // Assert
        missing.ShouldBeEmpty("controllers are [ApiController]");
    }

    [Fact]
    public void controller_actions_take_a_cancellation_token()
    {
        // Arrange
        var actions = Controllers
            .SelectMany(c => c.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
            .Where(m => !m.IsSpecialName && m.GetCustomAttribute<NonActionAttribute>() is null)
            .ToList();
        actions.ShouldNotBeEmpty();

        // Act
        var missing = actions
            .Where(m => m.GetParameters().All(p => p.ParameterType != typeof(CancellationToken)))
            .Select(m => $"{m.DeclaringType!.Name}.{m.Name}")
            .ToList();

        // Assert
        missing.ShouldBeEmpty("controller actions take a CancellationToken and pass it to HandleAsync");
    }
}
