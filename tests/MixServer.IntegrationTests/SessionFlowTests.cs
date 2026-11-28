using System.Net;
using System.Net.Http.Json;

namespace MixServer.IntegrationTests;

public sealed class SessionFlowTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _mix;
    private readonly MediaPath _otherMix;

    public SessionFlowTests()
    {
        _mix = _factory.AddMediaFile("mix.mp3");
        _otherMix = _factory.AddMediaFile("other-mix.mp3", "tagged.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task set_current_session_starts_the_file_paused_at_zero_on_the_requesting_device()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);

        // Act
        var updated = await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct);
        var current = await device.ReadCurrentSessionAsync(ct);

        // Assert
        updated.Session.ShouldNotBeNull();
        updated.Session.File.Path.ShouldBe(new PathDto(_mix.RootPath, _mix.RelativePath));
        current.Id.ShouldBe(updated.Session.Id);
        current.DeviceId.ShouldBe(device.DeviceId);
        current.Playing.ShouldBeFalse();
        current.CurrentTime.ShouldBe(0);
    }

    [Fact]
    public async Task sync_without_a_current_session_returns_404()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);

        // Act
        var response = await device.Http.PostAsJsonAsync("api/session/sync",
            new { playbackSessionId = (Guid?)null, playing = false, currentTime = 0 }, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task request_playback_from_another_device_transfers_playback_to_it()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var first = await _factory.CreateDeviceClientAsync(ct);
        var second = await _factory.CreateDeviceClientAsync(ct);
        await first.PostAsync("api/session", new { nodePath = _mix }, ct);

        // Act
        var granted = await second.PostAsync<PlaybackGrantedResponse>("api/session/request-playback", new { }, ct);
        var current = await first.ReadCurrentSessionAsync(ct);

        // Assert
        granted.DeviceId.ShouldBe(second.DeviceId);
        current.DeviceId.ShouldBe(second.DeviceId);
    }

    [Fact]
    public async Task playing_then_pausing_reports_the_pause_position_to_other_devices()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var other = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _mix }, ct);
        await device.PostAsync("api/session/request-playback", new { }, ct);

        // Act
        await device.PostAsync("api/session/playing", new { playing = true, currentTime = 0 }, ct);
        var whilePlaying = await other.ReadCurrentSessionAsync(ct);
        await device.PostAsync("api/session/playing", new { playing = false, currentTime = 12.5 }, ct);
        var afterPause = await other.ReadCurrentSessionAsync(ct);

        // Assert
        whilePlaying.Playing.ShouldBeTrue();
        afterPause.Playing.ShouldBeFalse();
        afterPause.CurrentTime.ShouldBe(12.5);
    }

    [Fact]
    public async Task request_pause_with_a_playback_device_returns_204_and_without_a_session_returns_404()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var withoutSession = await device.Http.PostAsync("api/session/request-pause", null, ct);
        await device.PostAsync("api/session", new { nodePath = _mix }, ct);

        // Act
        var withSession = await device.Http.PostAsync("api/session/request-pause", null, ct);

        // Assert
        withoutSession.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        withSession.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task seek_moves_the_session_position_and_a_negative_time_returns_400()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _mix }, ct);

        // Act
        var seek = await device.Http.PostAsJsonAsync("api/session/seek", new { time = 42 }, ct);
        var negative = await device.Http.PostAsJsonAsync("api/session/seek", new { time = -1 }, ct);
        var current = await device.ReadCurrentSessionAsync(ct);

        // Assert
        seek.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        negative.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        current.CurrentTime.ShouldBe(42);
    }

    [Fact]
    public async Task sync_from_the_playback_device_while_paused_stores_its_position()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var other = await _factory.CreateDeviceClientAsync(ct);
        var sessionId = (await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct))
            .Session!.Id;
        await device.PostAsync("api/session/request-playback", new { }, ct);

        // Act
        var sync = await device.PostAsync<SyncResponse>("api/session/sync",
            new { playbackSessionId = sessionId, playing = false, currentTime = 7 }, ct);
        var seenByOther = await other.ReadCurrentSessionAsync(ct);

        // Assert
        sync.UseClientState.ShouldBeFalse();
        sync.Session!.CurrentTime.ShouldBe(7);
        seenByOther.CurrentTime.ShouldBe(7);
    }

    [Fact]
    public async Task stale_paused_sync_from_a_device_that_did_not_play_last_keeps_the_server_position()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var stale = await _factory.CreateDeviceClientAsync(ct);
        var player = await _factory.CreateDeviceClientAsync(ct);
        var sessionId = (await stale.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct))
            .Session!.Id;
        await player.PostAsync("api/session/request-playback", new { }, ct);
        await player.PostAsync("api/session/playing", new { playing = true, currentTime = 0 }, ct);
        await player.PostAsync("api/session/playing", new { playing = false, currentTime = 80 }, ct);

        // Act
        var sync = await stale.PostAsync<SyncResponse>("api/session/sync",
            new { playbackSessionId = sessionId, playing = false, currentTime = 3 }, ct);

        // Assert
        sync.Session!.CurrentTime.ShouldBe(80);
    }

    [Fact]
    public async Task sync_with_a_different_session_id_returns_the_server_session_and_ignores_the_client_state()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var serverSession = (await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct))
            .Session!;

        // Act
        var sync = await device.PostAsync<SyncResponse>("api/session/sync",
            new { playbackSessionId = Guid.NewGuid(), playing = true, currentTime = 99 }, ct);

        // Assert
        sync.UseClientState.ShouldBeFalse();
        sync.Session!.Id.ShouldBe(serverSession.Id);
        sync.Session.CurrentTime.ShouldBe(0);
        sync.Session.Playing.ShouldBeFalse();
    }

    [Fact]
    public async Task history_lists_each_played_file_once_most_recent_first()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _mix }, ct);
        await device.PostAsync("api/session", new { nodePath = _otherMix }, ct);
        await device.PostAsync("api/session", new { nodePath = _mix }, ct);

        // Act
        var history = await device.GetAsync<HistoryResponse>("api/session/history", ct);

        // Assert
        history.Sessions.Select(s => s.File.Path.RelativePath).ShouldBe(["mix.mp3", "other-mix.mp3"]);
    }

    private sealed record PlaybackGrantedResponse(Guid? DeviceId, bool Playing, double CurrentTime);
}
