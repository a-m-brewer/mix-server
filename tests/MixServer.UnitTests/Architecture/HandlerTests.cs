using System.Text.RegularExpressions;
using MixServer.Application.Devices.Commands.DetectDevice;
using MixServer.Application.Devices.Commands.SetDeviceInteraction;
using MixServer.Application.Devices.Commands.SetDeviceOnline;
using MixServer.Application.Devices.Commands.UpdateDevicePlaybackCapabilities;
using MixServer.Application.FileExplorer.Commands.RefreshFolder;
using MixServer.Application.FileExplorer.Commands.RemoveMediaMetadata;
using MixServer.Application.FileExplorer.Commands.UpdateMediaMetadata;
using MixServer.Application.Queueing.Queries.GetCurrentQueue;
using MixServer.Application.Sessions.Commands.ClearCurrentSession;
using MixServer.Application.Sessions.Commands.RequestPause;
using MixServer.Application.Sessions.Commands.RequestPlayback;
using MixServer.Application.Sessions.Commands.SetPlaying;
using MixServer.Application.Streams.Commands.ProcessTranscode;
using MixServer.Application.Tracklists.Commands.ImportTracklist;
using MixServer.Application.Tracklists.Commands.SaveTracklist;
using MixServer.Domain.Interfaces;
using static MixServer.UnitTests.Architecture.MixServerArchitecture;

namespace MixServer.UnitTests.Architecture;

// "Validates first" is about statement order, which neither ArchUnitNET (dependencies only) nor IL (async
// bodies live in a compiler-generated state machine) shows simply, so these tests read the handler's source
// file and check the first statement of its HandleAsync block body.
public class HandlerTests
{
    // Request handlers that do not validate their request today. Ratchet: this list may only shrink, and
    // request_handlers_on_the_allow_list_still_do_not_validate_first fails once one of them is fixed.
    private static readonly Type[] NotValidatingYet =
    [
        typeof(ClearCurrentSessionCommandHandler),
        typeof(DetectDeviceCommandHandler),
        typeof(GetCurrentQueueQueryHandler),
        typeof(ImportTracklistCommandHandler),
        typeof(ProcessTranscodeCommandHandler),
        typeof(RefreshFolderCommandHandler),
        typeof(RemoveMediaMetadataCommandHandler),
        typeof(RequestPauseCommandHandler),
        typeof(RequestPlaybackCommandHandler),
        typeof(SaveTracklistCommandHandler),
        typeof(SetDeviceInteractionCommandHandler),
        typeof(SetDeviceOnlineCommandHandler),
        typeof(SetPlayingCommandHandler),
        typeof(UpdateDevicePlaybackCapabilitiesCommandHandler),
        typeof(UpdateMediaMetadataCommandHandler)
    ];

    // Handlers whose HandleAsync takes a request (IQueryHandler<TResponse> takes only a CancellationToken).
    private static readonly Type[] RequestHandlers = ApplicationAssembly.GetTypes()
        .Where(t => t is { IsClass: true, IsAbstract: false } && typeof(IHandler).IsAssignableFrom(t))
        .Where(t => t.GetMethods().Any(m =>
            m.Name == "HandleAsync" && m.GetParameters().FirstOrDefault()?.ParameterType != typeof(CancellationToken)))
        .ToArray();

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
            .Except(NotValidatingYet)
            .Select(h => (Handler: h.Name, FirstStatement: FirstStatementOfHandleAsync(h)))
            .Where(h => !ValidateAndThrow.IsMatch(h.FirstStatement))
            .Select(h => $"{h.Handler}: {h.FirstStatement}")
            .ToList();

        // Assert
        notValidatingFirst.ShouldBeEmpty(
            "HandleAsync starts with `await validator.ValidateAndThrowAsync(request, cancellationToken);`");
    }

    [Fact]
    public void request_handlers_on_the_allow_list_still_do_not_validate_first()
    {
        // Act
        var fixedHandlers = NotValidatingYet
            .Where(h => ValidateAndThrow.IsMatch(FirstStatementOfHandleAsync(h)))
            .Select(h => h.Name)
            .ToList();

        // Assert
        fixedHandlers.ShouldBeEmpty($"these handlers validate first now: remove them from {nameof(NotValidatingYet)}");
    }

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
