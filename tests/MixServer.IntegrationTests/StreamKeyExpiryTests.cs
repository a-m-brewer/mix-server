using System.Globalization;
using System.Net;

namespace MixServer.IntegrationTests;

/// <summary>
/// A session's stream key expires one day after it was generated, and both the expiry and the check are measured on
/// the server's clock (<see cref="MixServerFactory.Clock"/>).
/// </summary>
public sealed class StreamKeyExpiryTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _mix;

    public StreamKeyExpiryTests()
    {
        _mix = _factory.AddMediaFile("mix.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task stream_key_is_rejected_once_the_server_clock_passes_its_one_day_expiry()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var session = (await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct)).Session!;
        _factory.Clock.Offset = TimeSpan.FromDays(1) + TimeSpan.FromMinutes(1);

        // Act
        var response = await _factory.CreateClient().GetAsync(StreamUri(session, device), ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task stream_key_generated_on_the_server_clock_is_accepted_before_its_one_day_expiry()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        _factory.Clock.Offset = TimeSpan.FromDays(365);
        var session = (await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct)).Session!;
        _factory.Clock.Offset = TimeSpan.FromDays(365) + TimeSpan.FromHours(23);

        // Act
        var response = await _factory.CreateClient().GetAsync(StreamUri(session, device), ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    private static string StreamUri(SessionDto session, DeviceClient device) =>
        $"api/stream/{session.Id}?key={Uri.EscapeDataString(session.StreamKey.Key)}" +
        $"&expires={session.StreamKey.Expires.ToString("R", CultureInfo.InvariantCulture)}&deviceId={device.DeviceId}";
}
