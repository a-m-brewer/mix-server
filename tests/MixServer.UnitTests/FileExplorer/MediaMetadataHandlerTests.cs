using Microsoft.Extensions.Logging.Abstractions;
using MixServer.Application.FileExplorer.Commands.RemoveMediaMetadata;
using MixServer.Application.FileExplorer.Commands.UpdateMediaMetadata;
using MixServer.Domain.Callbacks;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.FileExplorer.Models.Metadata;
using MixServer.Domain.FileExplorer.Services.Caching;
using MixServer.Domain.Tracklists.Builders;
using MixServer.Domain.Tracklists.Factories;
using MixServer.Domain.Tracklists.Services;
using MixServer.UnitTests.Fixtures;
using Moq;

namespace MixServer.UnitTests.FileExplorer;

/// <summary>
/// Media info is read and removed by two independent background channels, so a removal can be handled before the
/// read of the same file has finished.
/// </summary>
public sealed class MediaMetadataHandlerTests : IDisposable
{
    private readonly TempFixture _file = new("plain.mp3");
    private readonly MediaInfoCache _cache = new();
    private readonly Mock<ICallbackService> _callbackService = new();
    private readonly Mock<ITagBuilderFactory> _tagBuilderFactory = new();

    public void Dispose() => _file.Dispose();

    private NodePath FilePath => new(Path.GetDirectoryName(_file.Path)!, Path.GetFileName(_file.Path));

    [Fact]
    public async Task removing_media_info_that_has_not_been_read_yet_still_announces_the_removal()
    {
        // Arrange
        var handler = new RemoveMediaMetadataCommandHandler(
            _callbackService.Object, NullLogger<RemoveMediaMetadataCommandHandler>.Instance, _cache,
            new RemoveMediaMetadataRequestValidator());

        // Act
        await handler.HandleAsync(new RemoveMediaMetadataRequest([FilePath]), TestContext.Current.CancellationToken);

        // Assert
        _callbackService.Verify(c => c.MediaInfoRemoved(It.Is<IReadOnlyCollection<NodePath>>(p => p.SequenceEqual(new[] { FilePath }))));
    }

    [Fact]
    public async Task reading_media_info_of_a_file_that_still_exists_caches_and_announces_it()
    {
        // Arrange
        var handler = UpdateHandler();
        _tagBuilderFactory.Setup(f => f.CreateReadOnly(_file.Path)).Returns(TagBuilder());

        // Act
        await handler.HandleAsync(new UpdateMediaMetadataRequest([FilePath]), TestContext.Current.CancellationToken);

        // Assert
        _cache.TryGet(FilePath, out _).ShouldBeTrue();
        _callbackService.Verify(c => c.MediaInfoUpdated(It.Is<IReadOnlyCollection<MediaInfo>>(m => m.Single().Path == FilePath)));
    }

    [Fact]
    public async Task a_file_deleted_while_its_media_info_is_read_is_not_cached_or_announced()
    {
        // Arrange
        var handler = UpdateHandler();
        _tagBuilderFactory.Setup(f => f.CreateReadOnly(_file.Path)).Returns(() =>
        {
            File.Delete(_file.Path);
            return TagBuilder();
        });

        // Act
        await handler.HandleAsync(new UpdateMediaMetadataRequest([FilePath]), TestContext.Current.CancellationToken);

        // Assert
        _cache.TryGet(FilePath, out _).ShouldBeFalse();
        _callbackService.Verify(c => c.MediaInfoUpdated(It.Is<IReadOnlyCollection<MediaInfo>>(m => m.Count == 0)));
    }

    private UpdateMediaMetadataCommandHandler UpdateHandler() => new(
        _callbackService.Object,
        NullLogger<UpdateMediaMetadataCommandHandler>.Instance,
        _cache,
        _tagBuilderFactory.Object,
        Mock.Of<ITracklistTagService>(),
        new UpdateMediaMetadataRequestValidator());

    private static IReadOnlyTagBuilder TagBuilder() =>
        Mock.Of<IReadOnlyTagBuilder>(b => b.Bitrate == 128 && b.Duration == TimeSpan.FromMinutes(1));
}
