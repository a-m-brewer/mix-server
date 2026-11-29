using MixServer.SignalR;

namespace MixServer.IntegrationTests;

/// <summary>
/// Media info (duration, bitrate, ...) is read from the tags in the background and kept in memory only, so after a
/// (re)start the first folder request finds none. Every file's media info must then reach the device that asked,
/// in the folder response or in a MediaInfoUpdated event, without asking for the folder again.
/// </summary>
public sealed class MediaInfoOnFirstLoadTests : IAsyncDisposable
{
    private const string MediaInfoUpdated = nameof(ISignalRCallbackClient.MediaInfoUpdated);

    private static readonly string[] MediaFiles = ["a.mp3", "b.mp3", "c.mp3"];

    private MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task the_first_folder_request_of_a_new_server_gets_every_files_media_info()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        AddMediaFiles();
        await using var device = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        var folder = await GetMediaFolderAsync(device, ct);

        // Assert
        await AssertEveryFileGetsMediaInfoAsync(device, folder, ct);
    }

    [Fact]
    public async Task the_first_folder_request_after_a_restart_gets_every_files_media_info()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        AddMediaFiles();
        await using (var before = await SignalRDevice.ConnectAsync(_factory, ct))
        {
            var folder = await GetMediaFolderAsync(before, ct);
            await AssertEveryFileGetsMediaInfoAsync(before, folder, ct);
        }

        _factory.KeepDirectoryOnDispose = true;
        await _factory.DisposeAsync();
        _factory = new MixServerFactory(_factory.RootDirectory);
        await using var device = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        var folderAfterRestart = await GetMediaFolderAsync(device, ct);

        // Assert
        await AssertEveryFileGetsMediaInfoAsync(device, folderAfterRestart, ct);
    }

    [Fact]
    public async Task a_device_that_connects_after_the_first_folder_request_gets_every_files_media_info_by_requesting_it_again()
    {
        // Arrange
        // The web client requests the folder while its SignalR connection is still starting, so the announcement of
        // the background read can go out before it listens; it requests the folder again once connected.
        var ct = TestContext.Current.CancellationToken;
        AddMediaFiles();
        var early = await _factory.CreateDeviceClientAsync(ct);
        (await early.Http.GetAsync($"api/node?rootPath={Uri.EscapeDataString(_factory.MediaDirectory)}&relativePath=", ct))
            .EnsureSuccessStatusCode();
        early.Http.Dispose();
        await using var device = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        var folder = await GetMediaFolderAsync(device, ct);

        // Assert
        await AssertEveryFileGetsMediaInfoAsync(device, folder, ct);
    }

    private void AddMediaFiles()
    {
        foreach (var fileName in MediaFiles)
        {
            _factory.AddMediaFile(fileName, fileName == "b.mp3" ? "plain.mp3" : "tagged.mp3");
        }
    }

    private Task<FolderResponse> GetMediaFolderAsync(SignalRDevice device, CancellationToken ct) =>
        device.Device.GetAsync<FolderResponse>(
            $"api/node?rootPath={Uri.EscapeDataString(_factory.MediaDirectory)}&relativePath=", ct);

    /// <summary>Files without media info in the response must each be covered by a MediaInfoUpdated event.</summary>
    private static async Task AssertEveryFileGetsMediaInfoAsync(SignalRDevice device, FolderResponse folder, CancellationToken ct)
    {
        var files = folder.Children.Where(c => c.Metadata?.IsMedia == true).ToList();
        files.Select(f => f.Path.RelativePath).Order().ShouldBe(MediaFiles);

        var missing = files
            .Where(f => f.Metadata!.MediaInfo is null)
            .Select(f => f.Path)
            .ToHashSet();

        while (missing.Count > 0)
        {
            var updated = await device.NextAsync<MediaInfoUpdatedEvent>(MediaInfoUpdated, ct);
            foreach (var mediaInfo in updated.MediaInfo)
            {
                mediaInfo.Bitrate.ShouldBeGreaterThan(0);
                missing.Remove(mediaInfo.NodePath);
            }
        }
    }

    private sealed record FolderResponse(List<FolderChild> Children);

    private sealed record FolderChild(PathDto Path, ChildMetadata? Metadata);

    private sealed record ChildMetadata(bool IsMedia, MediaInfoEvent? MediaInfo);
}
