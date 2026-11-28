using System.Net.Http.Json;
using Microsoft.AspNetCore.SignalR.Client;
using MixServer.SignalR;

namespace MixServer.IntegrationTests;

/// <summary>
/// Playback across two devices as the Angular client drives it: session, playing/pause and handover over HTTP,
/// the playing device's current time over the hub (UpdatePlaybackState), and the events each device receives.
/// </summary>
public sealed class SignalRPlaybackTests : IAsyncDisposable
{
    private const string SessionUpdated = nameof(ISignalRCallbackClient.CurrentSessionUpdated);
    private const string PlaybackStateUpdated = nameof(ISignalRCallbackClient.PlaybackStateUpdated);
    private const string PlaybackGranted = nameof(ISignalRCallbackClient.PlaybackGranted);
    private const string PauseRequested = nameof(ISignalRCallbackClient.PauseRequested);

    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _mix;

    public SignalRPlaybackTests()
    {
        _mix = _factory.AddMediaFile("mix.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task setting_the_session_on_a_sends_it_to_b_and_not_back_to_a()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        var started = await deviceA.Device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct);

        // Assert
        var seenByB = (await deviceB.NextAsync<SessionUpdatedEvent>(SessionUpdated, ct)).CurrentPlaybackSession!;
        seenByB.Id.ShouldBe(started.Session!.Id);
        seenByB.File.Path.RelativePath.ShouldBe("mix.mp3");
        seenByB.DeviceId.ShouldBe(deviceA.DeviceId);
        seenByB.Playing.ShouldBeFalse();
        seenByB.CurrentTime.ShouldBe(0);
        // The sender takes the session from the HTTP response.
        await deviceA.AssertNoEventAsync(SessionUpdated, ct);
    }

    [Fact]
    public async Task play_and_pause_on_a_reach_b_with_the_paused_position_and_not_a()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await deviceA.Device.PostAsync("api/session", new { nodePath = _mix }, ct);

        // Act
        await deviceA.Device.PostAsync("api/session/request-playback", new { }, ct);
        await deviceA.Device.PostAsync("api/session/playing", new { playing = true, currentTime = 0 }, ct);
        await deviceA.Device.PostAsync("api/session/playing", new { playing = false, currentTime = 30 }, ct);

        // Assert
        var granted = await deviceB.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct);
        var playing = await deviceB.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct);
        var paused = await deviceB.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct);
        granted.ShouldBe(new PlaybackStateEvent(deviceA.DeviceId, false, 0, "PlaybackGranted", true));
        playing.ShouldBe(new PlaybackStateEvent(deviceA.DeviceId, true, 0, "Playing", null));
        paused.ShouldBe(new PlaybackStateEvent(deviceA.DeviceId, false, 30, "Playing", null));
        await deviceB.AssertNoEventAsync(PlaybackStateUpdated, ct);
        await deviceA.AssertNoEventAsync(PlaybackStateUpdated, ct);
    }

    [Fact]
    public async Task current_time_sent_over_the_hub_by_the_playing_device_reaches_the_other_device()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await StartPlayingAsync(deviceA, ct);
        await deviceB.DrainAsync(ct);

        // Act
        // The client sends this with connection.send (fire and forget); invoking it waits for the hub to run it.
        await deviceA.Connection.InvokeAsync("UpdatePlaybackState", new { currentTime = 12.5 }, ct);

        // Assert
        var update = await deviceB.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct);
        update.ShouldBe(new PlaybackStateEvent(deviceA.DeviceId, true, 12.5, "CurrentTime", null));
        await deviceA.AssertNoEventAsync(PlaybackStateUpdated, ct);
    }

    [Fact]
    public async Task current_time_sent_over_the_hub_by_a_device_that_is_not_playing_is_ignored()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await StartPlayingAsync(deviceA, ct);
        await deviceA.DrainAsync(ct);

        // Act
        await deviceB.Connection.InvokeAsync("UpdatePlaybackState", new { currentTime = 99 }, ct);

        // Assert
        await deviceA.AssertNoEventAsync(PlaybackStateUpdated, ct);
        (await deviceA.Device.ReadCurrentSessionAsync(ct)).CurrentTime.ShouldBe(0);
    }

    [Fact]
    public async Task b_taking_over_asks_a_to_pause_and_continues_from_a_paused_position()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await StartPlayingAsync(deviceA, ct);
        await deviceB.DrainAsync(ct);

        // Act
        // The server holds B's request until A (still connected) reports its pause.
        var request = deviceB.Http.PostAsJsonAsync("api/session/request-playback", new { }, ct);
        await deviceA.NextAsync(PauseRequested, ct);
        await deviceA.Device.PostAsync("api/session/playing", new { playing = false, currentTime = 42 }, ct);
        var response = await request;
        response.EnsureSuccessStatusCode();
        var grantedToB = (await response.Content.ReadFromJsonAsync<PlaybackStateEvent>(ct))!;
        await deviceB.Device.PostAsync("api/session/playing", new { playing = true, currentTime = 42 }, ct);

        // Assert
        grantedToB.ShouldBe(new PlaybackStateEvent(deviceB.DeviceId, false, 42, "PlaybackGranted", false));
        (await deviceB.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct))
            .ShouldBe(new PlaybackStateEvent(deviceA.DeviceId, false, 42, "Playing", null));
        (await deviceA.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct))
            .ShouldBe(new PlaybackStateEvent(deviceB.DeviceId, false, 42, "PlaybackGranted", false));
        (await deviceA.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct))
            .ShouldBe(new PlaybackStateEvent(deviceB.DeviceId, true, 42, "Playing", null));
        // B asked for playback itself, so it takes the grant from the HTTP response.
        await deviceB.AssertNoEventAsync(PlaybackGranted, ct);
        await deviceB.AssertNoEventAsync(PauseRequested, ct);
        await deviceB.AssertNoEventAsync(PlaybackStateUpdated, ct);
        await deviceA.AssertNoEventAsync(PlaybackStateUpdated, ct);
    }

    [Fact]
    public async Task a_requesting_playback_on_b_sends_b_the_grant()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await StartPlayingAsync(deviceA, ct);

        // Act
        var request = deviceA.Http.PostAsJsonAsync("api/session/request-playback", new { deviceId = deviceB.DeviceId }, ct);
        await deviceA.NextAsync(PauseRequested, ct);
        await deviceA.Device.PostAsync("api/session/playing", new { playing = false, currentTime = 7 }, ct);
        (await request).EnsureSuccessStatusCode();

        // Assert
        (await deviceB.NextAsync<PlaybackStateEvent>(PlaybackGranted, ct))
            .ShouldBe(new PlaybackStateEvent(deviceB.DeviceId, false, 7, "PlaybackGranted", false));
        await deviceA.AssertNoEventAsync(PlaybackGranted, ct);
    }

    [Fact]
    public async Task seek_reaches_the_playing_device_and_the_device_that_sought_once_each()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await StartPlayingAsync(deviceA, ct);
        await deviceA.DrainAsync(ct);
        await deviceB.DrainAsync(ct);

        // Act
        await deviceB.Device.PostAsync("api/session/seek", new { time = 90 }, ct);

        // Assert
        var expected = new PlaybackStateEvent(deviceA.DeviceId, true, 90, "Seek", null);
        (await deviceA.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct)).ShouldBe(expected);
        (await deviceB.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct)).ShouldBe(expected);
        await deviceA.AssertNoEventAsync(PlaybackStateUpdated, ct);
        await deviceB.AssertNoEventAsync(PlaybackStateUpdated, ct);
    }

    [Fact]
    public async Task the_playing_device_disconnecting_pauses_playback_for_the_other_device()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await StartPlayingAsync(deviceA, ct);
        await deviceA.Connection.InvokeAsync("UpdatePlaybackState", new { currentTime = 20 }, ct);
        await deviceB.DrainAsync(ct);

        // Act
        await deviceA.DisposeAsync();

        // Assert
        (await deviceB.NextAsync<PlaybackStateEvent>(PlaybackStateUpdated, ct))
            .ShouldBe(new PlaybackStateEvent(null, false, 20, "Playing", null));
        (await deviceB.WaitForAsync<DeviceStateEvent>(nameof(ISignalRCallbackClient.DeviceStateUpdated),
            s => s.DeviceId == deviceA.DeviceId, ct)).Online.ShouldBeFalse();
    }

    private async Task StartPlayingAsync(SignalRDevice device, CancellationToken ct)
    {
        await device.Device.PostAsync("api/session", new { nodePath = _mix }, ct);
        await device.Device.PostAsync("api/session/request-playback", new { }, ct);
        await device.Device.PostAsync("api/session/playing", new { playing = true, currentTime = 0 }, ct);
    }
}
