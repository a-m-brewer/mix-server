using System.Reflection;
using System.Text.RegularExpressions;
using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using MixServer.Application.Devices.Commands.SetDeviceInteraction;
using MixServer.Application.Devices.Commands.SetDeviceOnline;
using MixServer.Application.Sessions.Commands.ClearCurrentSession;
using MixServer.Application.Sessions.Commands.RequestPause;
using MixServer.Domain.Interfaces;
using static MixServer.UnitTests.Architecture.MixServerArchitecture;

namespace MixServer.UnitTests.Architecture;

// "Validates first" is about statement order, which neither ArchUnitNET (dependencies only) nor IL (async
// bodies live in a compiler-generated state machine) shows simply, so these tests read the handler's source
// file and check the first statement of its HandleAsync block body.
public class HandlerTests
{
    // Requests with no input that can be invalid: no properties, or only bool properties. They get no validator (an
    // empty one would only hide that there is nothing to check) and their handlers do not validate. Every other
    // request needs a validator; inputless_requests_have_nothing_to_validate fails once a listed request gains input.
    private static readonly Dictionary<Type, string> InputlessRequests = new()
    {
        [typeof(ClearCurrentSessionCommand)] = "no properties: clears the current user's session",
        [typeof(RequestPauseCommand)] = "no properties: asks the current playback device to pause",
        [typeof(SetDeviceInteractionCommand)] = "a single bool (Interacted): both values are valid",
        [typeof(SetDeviceOnlineCommand)] = "a single bool (Online), set by the SignalR hub on connect and disconnect"
    };

    // Handlers whose HandleAsync takes a request (IQueryHandler<TResponse> takes only a CancellationToken).
    private static readonly Type[] RequestHandlers = ApplicationAssembly.GetTypes()
        .Where(t => t is { IsClass: true, IsAbstract: false } && typeof(IHandler).IsAssignableFrom(t))
        .Where(t => t.GetMethods().Any(m =>
            m.Name == "HandleAsync" && m.GetParameters().FirstOrDefault()?.ParameterType != typeof(CancellationToken)))
        .ToArray();

    // Registered the way Program.cs registers them.
    private static readonly IServiceProvider Validators = new ServiceCollection()
        .AddValidatorsFromAssemblies([HostAssembly, ApplicationAssembly, InfrastructureAssembly])
        .BuildServiceProvider();

    private static readonly Regex HandleAsyncBody = new(@"\bTask(<.+?>)?\s+HandleAsync\s*\([^)]*\)\s*\{",
        RegexOptions.Singleline);

    private static readonly Regex ValidateAndThrow = new(@"^await validator\.ValidateAndThrowAsync\(\w+, cancellationToken\);$");

    private static readonly Regex Comment = new(@"^(//[^\n]*\n\s*)+");

    [Fact]
    public void request_handlers_validate_first()
    {
        // Arrange
        RequestHandlers.ShouldNotBeEmpty();

        // Act
        var notValidatingFirst = RequestHandlers
            .Where(h => !InputlessRequests.ContainsKey(RequestType(h)))
            .Select(h => (Handler: h.Name, FirstStatement: FirstStatementOfHandleAsync(h)))
            .Where(h => !ValidateAndThrow.IsMatch(h.FirstStatement))
            .Select(h => $"{h.Handler}: {h.FirstStatement}")
            .ToList();

        // Assert
        notValidatingFirst.ShouldBeEmpty(
            "HandleAsync starts with `await validator.ValidateAndThrowAsync(request, cancellationToken);`");
    }

    [Fact]
    public void requests_with_input_have_a_registered_validator()
    {
        // Act
        var withoutValidator = RequestHandlers
            .Select(RequestType)
            .Where(r => !InputlessRequests.ContainsKey(r))
            .Where(r => Validators.GetService(typeof(IValidator<>).MakeGenericType(r)) is null)
            .Select(r => r.FullName)
            .ToList();

        // Assert
        withoutValidator.ShouldBeEmpty(
            $"add an AbstractValidator<T> next to the handler, or list the request in {nameof(InputlessRequests)} if it has nothing to validate");
    }

    [Fact]
    public void inputless_requests_have_nothing_to_validate()
    {
        // Arrange
        var requestTypes = RequestHandlers.Select(RequestType).ToHashSet();

        // Act
        var wronglyListed = InputlessRequests.Keys
            .Select(r => !requestTypes.Contains(r)
                ? $"{r.Name}: no handler takes it"
                : r.GetProperties(BindingFlags.Public | BindingFlags.Instance).FirstOrDefault(p => p.PropertyType != typeof(bool)) is { } input
                    ? $"{r.Name}: has input {input.Name} ({input.PropertyType.Name})"
                    : Validators.GetService(typeof(IValidator<>).MakeGenericType(r)) is not null
                        ? $"{r.Name}: has a validator"
                        : null)
            .OfType<string>()
            .ToList();

        // Assert
        wronglyListed.ShouldBeEmpty($"remove these from {nameof(InputlessRequests)} and validate them");
    }

    private static Type RequestType(Type handler) =>
        handler.GetMethods()
            .Single(m => m.Name == "HandleAsync" && m.DeclaringType == handler)
            .GetParameters()[0].ParameterType;

    private static string FirstStatementOfHandleAsync(Type handler)
    {
        // File names do not always match class names, and two handlers share a name, so find the file that
        // declares the handler in its namespace.
        var declaration = new Regex($@"^namespace {Regex.Escape(handler.Namespace!)};.*^public( \w+)* class {handler.Name}\b",
            RegexOptions.Singleline | RegexOptions.Multiline);
        var source = ApplicationSources.Where(s => declaration.IsMatch(s)).ShouldHaveSingleItem($"source of {handler.FullName}");
        var body = HandleAsyncBody.Match(source);
        body.Success.ShouldBeTrue($"{handler.FullName} has no HandleAsync with a block body");

        var rest = Comment.Replace(source[(body.Index + body.Length)..].TrimStart(), string.Empty);
        return Regex.Replace(rest[..(rest.IndexOf(';') + 1)], @"\s+", " ");
    }

    private static readonly string[] ApplicationSources = ReadApplicationSources();

    private static string[] ReadApplicationSources()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Join(directory.FullName, "MixServer.sln")))
        {
            directory = directory.Parent;
        }

        directory.ShouldNotBeNull("MixServer.sln not found above the test output directory");
        var application = Path.Join(directory.FullName, "src", "api", "MixServer.Application");
        return Directory.EnumerateFiles(application, "*.cs", SearchOption.AllDirectories)
            .Where(f => Path.GetRelativePath(application, f).Split(Path.DirectorySeparatorChar)[0] is not ("bin" or "obj"))
            .Select(File.ReadAllText)
            .ToArray();
    }
}
