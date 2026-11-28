using MixServer.SignalR;

namespace MixServer.IntegrationTests;

/// <summary>
/// Queue changes made over HTTP by device A reach device B as CurrentQueueUpdated (A takes them from the response),
/// except a folder re-sort, which has no queue in its response and so reaches both.
/// </summary>
public sealed class SignalRQueueTests : IAsyncDisposable
{
    private const string QueueUpdated = nameof(ISignalRCallbackClient.CurrentQueueUpdated);
    private const string SessionUpdated = nameof(ISignalRCallbackClient.CurrentSessionUpdated);

    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _first;
    private readonly MediaPath _third;

    public SignalRQueueTests()
    {
        _first = _factory.AddMediaFile("a-first.mp3");
        _factory.AddMediaFile("b-second.mp3");
        _third = _factory.AddMediaFile("c-third.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task setting_the_first_session_on_a_sends_b_the_folder_queue_once()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        var started = await deviceA.Device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _first }, ct);

        // Assert
        // Exactly one event, with the item ids the HTTP response (and so A) uses.
        var queue = await deviceB.NextAsync<QueueDto>(QueueUpdated, ct);
        queue.ShouldBeEquivalentTo(started.Queue);
        queue.Items.Select(FileName).ShouldBe(["a-first.mp3", "b-second.mp3", "c-third.mp3"]);
        await deviceB.AssertNoEventAsync(QueueUpdated, ct);
        await deviceA.AssertNoEventAsync(QueueUpdated, ct);
    }

    [Fact]
    public async Task adding_and_removing_a_queue_item_on_a_updates_b()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await deviceA.Device.PostAsync("api/session", new { nodePath = _first }, ct);
        await deviceB.DrainAsync(ct);

        // Act
        var added = await deviceA.Device.PostAsync<QueueDto>("api/queue", new { nodePath = _third }, ct);
        var afterAdd = await deviceB.NextAsync<QueueDto>(QueueUpdated, ct);
        var userItem = added.Items.Single(i => i.Type == "User");
        (await deviceA.Http.DeleteAsync($"api/queue/item/{userItem.Id}", ct)).EnsureSuccessStatusCode();
        var afterRemove = await deviceB.NextAsync<QueueDto>(QueueUpdated, ct);

        // Assert
        afterAdd.ShouldBeEquivalentTo(added);
        afterAdd.Items.Select(i => (FileName(i), i.Type))
            .ShouldBe([("a-first.mp3", "Folder"), ("c-third.mp3", "User"), ("b-second.mp3", "Folder"), ("c-third.mp3", "Folder")]);
        afterRemove.Items.ShouldAllBe(i => i.Type == "Folder");
        afterRemove.Items.Select(FileName).ShouldBe(["a-first.mp3", "b-second.mp3", "c-third.mp3"]);
        await deviceB.AssertNoEventAsync(QueueUpdated, ct);
        await deviceA.AssertNoEventAsync(QueueUpdated, ct);
    }

    [Fact]
    public async Task setting_the_queue_position_on_a_sends_b_the_queue_and_the_new_session()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        var initial = await deviceA.Device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _first }, ct);
        var target = initial.Queue.Items.Single(i => FileName(i) == "c-third.mp3");
        await deviceB.DrainAsync(ct);

        // Act
        var updated = await deviceA.Device.PostAsync<CurrentSessionUpdatedDto>(
            "api/queue/position", new { queueItemId = target.Id }, ct);

        // Assert
        var queue = await deviceB.NextAsync<QueueDto>(QueueUpdated, ct);
        var session = (await deviceB.NextAsync<SessionUpdatedEvent>(SessionUpdated, ct)).CurrentPlaybackSession!;
        queue.CurrentQueuePosition.ShouldBe(target.Id);
        session.Id.ShouldBe(updated.Session!.Id);
        session.File.Path.RelativePath.ShouldBe("c-third.mp3");
        await deviceB.AssertNoEventAsync(QueueUpdated, ct);
        await deviceB.AssertNoEventAsync(SessionUpdated, ct);
        await deviceA.AssertNoEventAsync(QueueUpdated, ct);
        await deviceA.AssertNoEventAsync(SessionUpdated, ct);
    }

    [Fact]
    public async Task re_sorting_the_queue_folder_on_a_sends_the_reordered_queue_and_folder_to_both_devices()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await deviceA.Device.PostAsync("api/session", new { nodePath = _first }, ct);
        await deviceB.DrainAsync(ct);

        // Act
        await deviceA.Device.PostAsync("api/node/sort", new
        {
            nodePath = new { rootPath = _factory.MediaDirectory, relativePath = "" },
            descending = true,
            sortMode = "Name"
        }, ct);

        // Assert
        (await deviceA.Device.GetAsync<QueueDto>("api/queue", ct)).Items.Select(FileName)
            .ShouldBe(["c-third.mp3", "b-second.mp3", "a-first.mp3"]);
        // The sort request returns nothing, so the sender also needs the events.
        foreach (var device in new[] { deviceA, deviceB })
        {
            var queue = await device.NextAsync<QueueDto>(QueueUpdated, ct);
            queue.Items.Select(FileName).ShouldBe(["c-third.mp3", "b-second.mp3", "a-first.mp3"]);
            var folder = await device.NextAsync<FolderEvent>(nameof(ISignalRCallbackClient.FolderSorted), ct);
            folder.Node.Path.ShouldBe(new PathDto(_factory.MediaDirectory, ""));
            folder.Sort.ShouldBe(new FolderSortEvent(true, "Name"));
            await device.AssertNoEventAsync(QueueUpdated, ct);
        }
    }

    private static string FileName(QueueItemDto item) => item.File.Path.RelativePath;
}
