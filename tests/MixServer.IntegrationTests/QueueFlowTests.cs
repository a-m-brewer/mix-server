using System.Net;
using System.Net.Http.Json;

namespace MixServer.IntegrationTests;

public sealed class QueueFlowTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _first;
    private readonly MediaPath _second;
    private readonly MediaPath _third;

    public QueueFlowTests()
    {
        _first = _factory.AddMediaFile("a-first.mp3");
        _second = _factory.AddMediaFile("b-second.mp3");
        _third = _factory.AddMediaFile("c-third.mp3", "tagged.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task setting_the_current_session_queues_the_folder_with_that_file_current()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);

        // Act
        var updated = await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _second }, ct);

        // Assert
        updated.Queue.Items.Select(FileName).ShouldBe(["a-first.mp3", "b-second.mp3", "c-third.mp3"]);
        updated.Queue.Items.ShouldAllBe(i => i.Type == "Folder");
        CurrentFileName(updated.Queue).ShouldBe("b-second.mp3");
    }

    [Fact]
    public async Task add_to_queue_adds_a_user_item_after_the_current_item_and_re_reading_the_queue_returns_it()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _first }, ct);

        // Act
        var added = await device.PostAsync<QueueDto>("api/queue", new { nodePath = _third }, ct);
        var reread = await device.GetAsync<QueueDto>("api/queue", ct);
        var readByAnotherDevice = await (await _factory.CreateDeviceClientAsync(ct)).GetAsync<QueueDto>("api/queue", ct);

        // Assert
        added.Items.Select(i => (FileName(i), i.Type))
            .ShouldBe([("a-first.mp3", "Folder"), ("c-third.mp3", "User"), ("b-second.mp3", "Folder"), ("c-third.mp3", "Folder")]);
        reread.ShouldBeEquivalentTo(added);
        readByAnotherDevice.ShouldBeEquivalentTo(added);
    }

    [Fact]
    public async Task user_items_after_the_same_folder_item_are_ordered_by_when_they_were_added_on_the_server_clock()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _first }, ct);
        _factory.Clock.Offset = TimeSpan.FromHours(1);
        await device.PostAsync<QueueDto>("api/queue", new { nodePath = _third }, ct);
        _factory.Clock.Offset = TimeSpan.Zero;

        // Act
        var added = await device.PostAsync<QueueDto>("api/queue", new { nodePath = _second }, ct);

        // Assert
        added.Items.Select(i => (FileName(i), i.Type)).ShouldBe([
            ("a-first.mp3", "Folder"), ("b-second.mp3", "User"), ("c-third.mp3", "User"),
            ("b-second.mp3", "Folder"), ("c-third.mp3", "Folder")
        ]);
    }

    [Fact]
    public async Task set_queue_position_moves_the_current_item_and_switches_the_session_to_its_file()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var initial = await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _first }, ct);
        var target = initial.Queue.Items.Single(i => FileName(i) == "c-third.mp3");

        // Act
        var updated = await device.PostAsync<CurrentSessionUpdatedDto>("api/queue/position", new { queueItemId = target.Id }, ct);
        var reread = await device.GetAsync<QueueDto>("api/queue", ct);
        var session = await device.ReadCurrentSessionAsync(ct);

        // Assert
        updated.Queue.CurrentQueuePosition.ShouldBe(target.Id);
        updated.Session!.File.Path.RelativePath.ShouldBe("c-third.mp3");
        reread.CurrentQueuePosition.ShouldBe(target.Id);
        session.File.Path.RelativePath.ShouldBe("c-third.mp3");
    }

    [Fact]
    public async Task remove_from_queue_removes_the_user_item_and_keeps_the_folder_items()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _first }, ct);
        var added = await device.PostAsync<QueueDto>("api/queue", new { nodePath = _third }, ct);
        var userItem = added.Items.Single(i => i.Type == "User");

        // Act
        var response = await device.Http.DeleteAsync($"api/queue/item/{userItem.Id}", ct);
        var reread = await device.GetAsync<QueueDto>("api/queue", ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        reread.Items.Select(FileName).ShouldBe(["a-first.mp3", "b-second.mp3", "c-third.mp3"]);
        reread.Items.ShouldAllBe(i => i.Type == "Folder");
    }

    [Fact]
    public async Task removing_the_current_queue_item_returns_400_and_leaves_the_queue_unchanged()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _first }, ct);
        await device.PostAsync<QueueDto>("api/queue", new { nodePath = _third }, ct);
        var userItem = (await device.GetAsync<QueueDto>("api/queue", ct)).Items.Single(i => i.Type == "User");
        var current = (await device.PostAsync<CurrentSessionUpdatedDto>(
            "api/queue/position", new { queueItemId = userItem.Id }, ct)).Queue;

        // Act
        var response = await device.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "api/queue/item")
        {
            Content = JsonContent.Create(new { queueItems = new[] { userItem.Id } })
        }, ct);
        var reread = await device.GetAsync<QueueDto>("api/queue", ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        reread.ShouldBeEquivalentTo(current);
    }

    private static string FileName(QueueItemDto item) => item.File.Path.RelativePath;

    private static string CurrentFileName(QueueDto queue) =>
        FileName(queue.Items.Single(i => i.Id == queue.CurrentQueuePosition));
}
