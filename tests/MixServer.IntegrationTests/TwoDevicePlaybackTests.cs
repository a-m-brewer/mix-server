using System.Net.Http.Json;

namespace MixServer.IntegrationTests;

public sealed class TwoDevicePlaybackTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task pause_position_from_a_device_that_resumed_via_sync_is_what_the_session_reports()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var mix = _factory.AddMediaFile("mix.mp3");
        var deviceA = await _factory.CreateDeviceClientAsync(ct);
        var deviceB = await _factory.CreateDeviceClientAsync(ct);

        // A starts the file, gets playback, plays and pauses at 30s (A is the playback device, so it reports it).
        var started = await PostAsync<CurrentSessionUpdatedDto>(deviceA, "api/session", new { nodePath = mix }, ct);
        var sessionId = started.Session!.Id;
        (await deviceA.Http.PostAsJsonAsync("api/session/request-playback", new { }, ct)).EnsureSuccessStatusCode();
        (await deviceA.Http.PostAsJsonAsync("api/session/playing", new { playing = true, currentTime = 0 }, ct))
            .EnsureSuccessStatusCode();
        (await deviceA.Http.PostAsJsonAsync("api/session/playing", new { playing = false, currentTime = 30 }, ct))
            .EnsureSuccessStatusCode();

        // B, which already had the session loaded, reconnects while its audio element is playing from 30s.
        var resumed = await PostAsync<SyncResponse>(deviceB, "api/session/sync",
            new { playbackSessionId = sessionId, playing = true, currentTime = 30 }, ct);
        resumed.UseClientState.ShouldBeTrue();
        resumed.Session!.DeviceId.ShouldBe(deviceB.DeviceId);

        // Act
        // B pauses at 50s. Its client kept its own (stale, A-owned) session state because the server said to use
        // the client state, so it does not see itself as the playback device and only reports the pause on its
        // next sync.
        var paused = await PostAsync<SyncResponse>(deviceB, "api/session/sync",
            new { playbackSessionId = sessionId, playing = false, currentTime = 50 }, ct);
        var seenByA = await PostAsync<SyncResponse>(deviceA, "api/session/sync",
            new { playbackSessionId = (Guid?)null, playing = false, currentTime = 0 }, ct);

        // Assert
        paused.Session!.CurrentTime.ShouldBe(50);
        seenByA.Session!.CurrentTime.ShouldBe(50);
        seenByA.Session.Playing.ShouldBeFalse();
    }

    private static async Task<T> PostAsync<T>(DeviceClient device, string uri, object body, CancellationToken ct)
    {
        var response = await device.Http.PostAsJsonAsync(uri, body, ct);
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<T>(ct))!;
    }
}
