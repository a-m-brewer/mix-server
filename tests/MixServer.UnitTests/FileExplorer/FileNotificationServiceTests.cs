using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using MixServer.Domain.Callbacks;
using MixServer.Domain.FileExplorer.Converters;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.FileExplorer.Models.Caching;
using MixServer.Domain.FileExplorer.Models.Metadata;
using MixServer.Domain.FileExplorer.Services;
using MixServer.Domain.FileExplorer.Services.Caching;
using MixServer.Domain.FileExplorer.Settings;
using MixServer.Domain.Sessions.Repositories;
using MixServer.Domain.Settings;
using MixServer.Domain.Streams.Caches;
using MixServer.Domain.Streams.Events;
using Moq;

namespace MixServer.UnitTests.FileExplorer;

public sealed class FileNotificationServiceTests : IDisposable
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(15);

    private readonly DirectoryInfo _tempDirectory = Directory.CreateTempSubdirectory("mix-server-tests-");
    private readonly string _mediaRoot;

    private readonly Mock<ICallbackService> _callbackService = new();
    private readonly Mock<ILogger<FileNotificationService>> _logger = new();
    private readonly Mock<ITranscodeCache> _transcodeCache = new();

    // The handler runs as async void: its first log entry or its callback is what ends it.
    private readonly TaskCompletionSource<LogLevel> _logged = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource<IFileExplorerNode> _notified = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public FileNotificationServiceTests()
    {
        _mediaRoot = _tempDirectory.CreateSubdirectory("media").FullName;

        _callbackService.Setup(s => s.ConnectedUserIds).Returns([]);
        _callbackService
            .Setup(s => s.FileExplorerNodeUpdated(It.IsAny<Dictionary<string, int>>(), It.IsAny<IFileExplorerNode>(), It.IsAny<NodePath?>()))
            .Callback((Dictionary<string, int> _, IFileExplorerNode node, NodePath? _) => _notified.TrySetResult(node))
            .Returns(Task.CompletedTask);
        _logger
            .Setup(l => l.Log(
                It.IsAny<LogLevel>(),
                It.IsAny<EventId>(),
                It.IsAny<It.IsAnyType>(),
                It.IsAny<Exception?>(),
                It.IsAny<Func<It.IsAnyType, Exception?, string>>()))
            .Callback(new InvocationAction(invocation => _logged.TrySetResult((LogLevel)invocation.Arguments[0])));

        CreateService().Initialize();
    }

    public void Dispose()
    {
        _tempDirectory.Delete(recursive: true);
    }

    [Theory]
    [InlineData("gone.mp3")]
    [InlineData("gone-folder/gone.mp3")]
    public async Task transcode_status_updated_for_a_file_that_is_gone_logs_no_error_and_notifies_nobody(string relativePath)
    {
        // Arrange
        var path = new NodePath(_mediaRoot, relativePath);

        // Act
        RaiseTranscodeStatusUpdated(path);

        // Assert
        var level = await _logged.Task.WaitAsync(Timeout, TestContext.Current.CancellationToken);
        level.ShouldBe(LogLevel.Information);
        _notified.Task.IsCompleted.ShouldBeFalse();
    }

    [Fact]
    public async Task transcode_status_updated_for_an_existing_file_notifies_with_that_file()
    {
        // Arrange
        var path = new NodePath(_mediaRoot, "mix.mp3");
        await File.WriteAllTextAsync(path.AbsolutePath, string.Empty, TestContext.Current.CancellationToken);

        // Act
        RaiseTranscodeStatusUpdated(path);

        // Assert
        var node = await _notified.Task.WaitAsync(Timeout, TestContext.Current.CancellationToken);
        node.Path.ShouldBe(path);
        _logged.Task.IsCompleted.ShouldBeFalse();
    }

    private void RaiseTranscodeStatusUpdated(NodePath path)
    {
        _transcodeCache.Raise(c => c.TranscodeStatusUpdated += null, new TranscodeStatusUpdatedEventArgs { Path = path });
    }

    private FileNotificationService CreateService()
    {
        var rootFolder = new RootFileExplorerFolder(
            Options.Create(new CacheFolderSettings { Directory = _tempDirectory.CreateSubdirectory("cache").FullName }),
            Options.Create(new RootFolderSettings { Children = _mediaRoot }));

        var metadataConverter = new Mock<IFileMetadataConverter>();
        metadataConverter.Setup(c => c.Convert(It.IsAny<FileInfo>())).Returns(Mock.Of<IFileMetadata>());

        var folderCacheService = new FolderCacheService(
            NullLogger<FolderCacheService>.Instance,
            NullLoggerFactory.Instance,
            Options.Create(new FolderCacheSettings()),
            new FileExplorerConverter(metadataConverter.Object, rootFolder),
            rootFolder);

        var folderSortRepository = new Mock<IFolderSortRepository>();
        folderSortRepository
            .Setup(r => r.GetFolderSortsAsync(It.IsAny<IReadOnlyCollection<string>>(), It.IsAny<NodePath>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync([]);

        var serviceProvider = new ServiceCollection()
            .AddSingleton(folderSortRepository.Object)
            .BuildServiceProvider();

        return new FileNotificationService(
            _callbackService.Object,
            folderCacheService,
            _logger.Object,
            serviceProvider,
            _transcodeCache.Object);
    }
}
