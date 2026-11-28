using System.Net.Http.Json;
using MixServer.SignalR;

namespace MixServer.IntegrationTests;

/// <summary>
/// File explorer events. Refresh is answered over HTTP and sent to the other devices; file changes in a folder the
/// server has cached are picked up by its FileSystemWatcher (inotify, no polling) and sent to every connection, so
/// those tests wait for the event about their file rather than asserting the exact sequence (each change is
/// announced by its own concurrent handler, so their order is not guaranteed).
/// </summary>
public sealed class SignalRFileExplorerTests : IAsyncDisposable
{
    private const string NodeUpdated = nameof(ISignalRCallbackClient.FileExplorerNodeUpdated);
    private const string NodeDeleted = nameof(ISignalRCallbackClient.FileExplorerNodeDeleted);
    private const string MediaInfoUpdated = nameof(ISignalRCallbackClient.MediaInfoUpdated);
    private const string MediaInfoRemoved = nameof(ISignalRCallbackClient.MediaInfoRemoved);

    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _mix;

    public SignalRFileExplorerTests()
    {
        _mix = _factory.AddMediaFile("mix.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    private PathDto MediaFolder => new(_factory.MediaDirectory, "");

    private PathDto InMedia(string fileName) => new(_factory.MediaDirectory, fileName);

    [Fact]
    public async Task refreshing_a_folder_on_a_sends_it_to_b_and_not_back_to_a()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        await deviceA.Device.PostAsync("api/node/refresh", new { nodePath = MediaFolder }, ct);

        // Assert
        var folder = await deviceB.NextAsync<FolderEvent>(nameof(ISignalRCallbackClient.FolderRefreshed), ct);
        folder.Node.Path.ShouldBe(MediaFolder);
        folder.Children.Select(c => c.Path.RelativePath).ShouldContain("mix.mp3");
        await deviceA.AssertNoEventAsync(nameof(ISignalRCallbackClient.FolderRefreshed), ct);
    }

    [Fact]
    public async Task copying_a_file_into_a_cached_folder_sends_both_devices_the_new_node_and_its_media_info()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await LoadMediaFolderAsync(deviceA, ct);

        // Act
        await deviceA.Device.PostAsync("api/nodemanagement", new
        {
            sourcePath = InMedia("mix.mp3"),
            destinationPath = InMedia("copy.mp3"),
            move = false,
            overwrite = false
        }, ct);

        // Assert
        foreach (var device in new[] { deviceA, deviceB })
        {
            // The copy is also reported as changed (attributes), from a concurrent handler, so it may arrive first.
            await device.WaitForAsync<NodeUpdatedEvent>(NodeUpdated,
                e => e.Node.Path == InMedia("copy.mp3") && e.OldPath is null, ct);
            var mediaInfo = await device.WaitForAsync<MediaInfoUpdatedEvent>(MediaInfoUpdated,
                e => e.MediaInfo.Any(m => m.NodePath == InMedia("copy.mp3")), ct);
            mediaInfo.MediaInfo.Single(m => m.NodePath == InMedia("copy.mp3")).Bitrate.ShouldBeGreaterThan(0);
        }
    }

    [Fact]
    public async Task a_new_file_is_sent_with_its_index_in_the_default_sort_when_the_user_has_no_saved_sort()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        _factory.AddMediaFile("a.mp3");
        _factory.AddMediaFile("b.mp3");
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await LoadMediaFolderAsync(deviceA, ct);

        // Act
        await CopyMixToAsync(deviceA, "c.mp3", ct);

        // Assert
        // The default sort is by name, ascending, folders first: Generated Folder, a, b, c, mix.
        foreach (var device in new[] { deviceA, deviceB })
        {
            var added = await device.WaitForAsync<NodeUpdatedEvent>(NodeUpdated,
                e => e.Node.Path == InMedia("c.mp3") && e.OldPath is null, ct);
            added.Index.ShouldBe(3);
        }
    }

    [Fact]
    public async Task a_new_file_is_sent_with_its_index_in_the_users_saved_sort()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        _factory.AddMediaFile("a.mp3");
        _factory.AddMediaFile("b.mp3");
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await LoadMediaFolderAsync(deviceA, ct);
        await deviceA.Device.PostAsync("api/node/sort", new { nodePath = MediaFolder, descending = true, sortMode = "Name" }, ct);

        // Act
        await CopyMixToAsync(deviceA, "c.mp3", ct);

        // Assert
        // By name, descending, folders first: Generated Folder, mix, c, b, a.
        foreach (var device in new[] { deviceA, deviceB })
        {
            var added = await device.WaitForAsync<NodeUpdatedEvent>(NodeUpdated,
                e => e.Node.Path == InMedia("c.mp3") && e.OldPath is null, ct);
            added.Index.ShouldBe(2);
        }
    }

    [Fact]
    public async Task renaming_a_file_on_disk_sends_the_node_with_its_old_path_and_removes_the_old_media_info()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await LoadMediaFolderAsync(deviceA, ct);

        // Act
        File.Move(Path.Join(_factory.MediaDirectory, "mix.mp3"), Path.Join(_factory.MediaDirectory, "renamed.mp3"));

        // Assert
        foreach (var device in new[] { deviceA, deviceB })
        {
            await device.WaitForAsync<NodeUpdatedEvent>(NodeUpdated,
                e => e.Node.Path == InMedia("renamed.mp3") && e.OldPath == InMedia("mix.mp3"), ct);
            await device.WaitForAsync<MediaInfoRemovedEvent>(MediaInfoRemoved, e => e.NodePaths.Contains(InMedia("mix.mp3")), ct);
        }
    }

    [Fact]
    public async Task deleting_a_file_sends_both_devices_the_deletion_and_removes_its_media_info()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await LoadMediaFolderAsync(deviceA, ct);

        // Act
        var response = await deviceA.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "api/nodemanagement")
        {
            Content = JsonContent.Create(new { nodePath = _mix })
        }, ct);

        // Assert
        response.EnsureSuccessStatusCode();
        foreach (var device in new[] { deviceA, deviceB })
        {
            var deleted = await device.WaitForAsync<NodeDeletedEvent>(NodeDeleted, e => e.NodePath == InMedia("mix.mp3"), ct);
            deleted.Parent.Path.ShouldBe(MediaFolder);
            await device.WaitForAsync<MediaInfoRemovedEvent>(MediaInfoRemoved, e => e.NodePaths.Contains(InMedia("mix.mp3")), ct);
        }
    }

    private Task CopyMixToAsync(SignalRDevice device, string fileName, CancellationToken ct) =>
        device.Device.PostAsync("api/nodemanagement", new
        {
            sourcePath = InMedia("mix.mp3"),
            destinationPath = InMedia(fileName),
            move = false,
            overwrite = false
        }, ct);

    /// <summary>
    /// Caches the media folder, which starts its FileSystemWatcher before the response, and waits for the background
    /// read of mix.mp3's media info: removing it only announces media info that was already read.
    /// </summary>
    private async Task LoadMediaFolderAsync(SignalRDevice device, CancellationToken ct)
    {
        (await device.Http.GetAsync($"api/node?rootPath={Uri.EscapeDataString(_factory.MediaDirectory)}&relativePath=", ct))
            .EnsureSuccessStatusCode();
        await device.WaitForAsync<MediaInfoUpdatedEvent>(MediaInfoUpdated,
            e => e.MediaInfo.Any(m => m.NodePath == InMedia("mix.mp3")), ct);
    }
}
