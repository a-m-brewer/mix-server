using System.Reflection;
using System.Runtime.CompilerServices;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using MixServer.Domain.Callbacks;
using MixServer.SignalR;
using static MixServer.UnitTests.Architecture.MixServerArchitecture;

namespace MixServer.UnitTests.Architecture;

// An .editorconfig naming rule (required_modifiers = async) only sees methods declared `async`, not interface
// methods or methods that return a Task without awaiting, so this reads the compiled assemblies instead.
public class AsyncNamingTests
{
    private static readonly Assembly[] ProductionAssemblies =
        [DomainAssembly, ApplicationAssembly, InfrastructureAssembly, HostAssembly];

    // Methods named by a contract outside this rule: controller actions (routes and the generated NSwag client),
    // SignalR hub methods and ISignalRCallbackClient methods (the names the clients bind to).
    private static readonly Type[] ExemptTypes = [typeof(ControllerBase), typeof(Hub), typeof(ISignalRCallbackClient)];

    // Existing violations, by declaring type. The list may only shrink: task_returning_methods_end_with_async fails
    // for a type not listed here, and allow_listed_types_still_have_violations once a listed type is fixed.
    private static readonly Dictionary<Type, string> AllowList = new()
    {
        [typeof(ICallbackService)] = "18 methods named after the ISignalRCallbackClient events they send",
        [typeof(SignalRCallbackService)] = "implements ICallbackService"
    };

    [Fact]
    public void task_returning_methods_end_with_async()
    {
        // Act
        var missingSuffix = MissingSuffix().Where(m => !AllowList.ContainsKey(m.DeclaringType!)).Select(Name).ToList();

        // Assert
        missingSuffix.ShouldBeEmpty("methods returning Task, Task<T>, ValueTask or ValueTask<T> end with Async");
    }

    [Fact]
    public void allow_listed_types_still_have_violations()
    {
        // Act
        var violating = MissingSuffix().Select(m => m.DeclaringType!).ToHashSet();
        var fixedTypes = AllowList.Keys.Where(t => !violating.Contains(t)).Select(t => t.FullName).ToList();

        // Assert
        fixedTypes.ShouldBeEmpty($"remove these from {nameof(AllowList)}");
    }

    private static List<MethodInfo> MissingSuffix()
    {
        var methods = ProductionAssemblies
            .SelectMany(a => a.GetTypes())
            .Where(t => !t.IsDefined(typeof(CompilerGeneratedAttribute)) && !ExemptTypes.Any(e => e.IsAssignableFrom(t)))
            .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance |
                                          BindingFlags.Static | BindingFlags.DeclaredOnly)
                .Where(m => !m.IsSpecialName && !m.Name.Contains('<') && !m.Name.Contains('.'))
                .Where(m => !ImplementsExternalContract(t, m)))
            .ToList();
        methods.ShouldNotBeEmpty();

        return methods
            .Where(m => IsAwaitable(m.ReturnType) && !m.Name.EndsWith("Async", StringComparison.Ordinal))
            .ToList();
    }

    private static string Name(MethodInfo method) => $"{method.DeclaringType!.FullName}.{method.Name}";

    private static bool IsAwaitable(Type type) =>
        type == typeof(Task) || type == typeof(ValueTask) ||
        (type.IsGenericType && type.GetGenericTypeDefinition() is var d && (d == typeof(Task<>) || d == typeof(ValueTask<>)));

    // Overrides and interface implementations of framework types keep the framework's names.
    private static bool ImplementsExternalContract(Type type, MethodInfo method)
    {
        if (!IsProduction(method.GetBaseDefinition().DeclaringType!))
        {
            return true;
        }

        return !type.IsInterface && type.GetInterfaces()
            .Where(i => !IsProduction(i))
            .Any(i => type.GetInterfaceMap(i).TargetMethods.Contains(method));
    }

    private static bool IsProduction(Type type) => ProductionAssemblies.Contains(type.Assembly);
}
