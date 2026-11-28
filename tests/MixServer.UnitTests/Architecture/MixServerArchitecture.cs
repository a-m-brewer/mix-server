using ArchUnitNET.Domain;
using ArchUnitNET.Fluent;
using ArchUnitNET.Loader;
using MixServer.Application.Users.Dtos;
using MixServer.Domain.Interfaces;
using MixServer.Infrastructure.EF;
using static ArchUnitNET.Fluent.ArchRuleDefinition;
using Assembly = System.Reflection.Assembly;

namespace MixServer.UnitTests.Architecture;

/// <summary>The four production assemblies, loaded once for every architecture test.</summary>
internal static class MixServerArchitecture
{
    public static readonly Assembly DomainAssembly = typeof(IHandler).Assembly;
    public static readonly Assembly ApplicationAssembly = typeof(UserDto).Assembly;
    public static readonly Assembly InfrastructureAssembly = typeof(MixServerDbContext).Assembly;
    public static readonly Assembly HostAssembly = typeof(Program).Assembly;

    public static readonly ArchUnitNET.Domain.Architecture Production = new ArchLoader()
        .LoadAssemblies(DomainAssembly, ApplicationAssembly, InfrastructureAssembly, HostAssembly)
        .Build();

    public static readonly IObjectProvider<IType> DomainLayer = Layer(DomainAssembly);
    public static readonly IObjectProvider<IType> ApplicationLayer = Layer(ApplicationAssembly);
    public static readonly IObjectProvider<IType> InfrastructureLayer = Layer(InfrastructureAssembly);
    public static readonly IObjectProvider<IType> HostLayer = Layer(HostAssembly);

    private static IObjectProvider<IType> Layer(Assembly assembly) =>
        Types().That().ResideInAssembly(assembly).As($"{assembly.GetName().Name} layer");
}
