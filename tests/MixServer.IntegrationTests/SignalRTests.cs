using System.Net;
using MixServer.SignalR;

namespace MixServer.IntegrationTests;

public sealed class SignalRTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task two_devices_of_the_user_connect_and_each_sees_the_other_come_online()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);

        // Assert
        // B's capability and interaction calls before connecting also reach A (offline); wait for it to come online.
        var seenByA = await deviceA.WaitForAsync<DeviceStateEvent>(nameof(ISignalRCallbackClient.DeviceStateUpdated),
            s => s.DeviceId == deviceB.DeviceId && s.Online, ct);
        var seenByB = await deviceB.WaitForAsync<DeviceStateEvent>(nameof(ISignalRCallbackClient.DeviceStateUpdated),
            s => s.DeviceId == deviceB.DeviceId && s.Online, ct);
        seenByA.InteractedWith.ShouldBeTrue();
        seenByB.InteractedWith.ShouldBeTrue();
    }

    [Fact]
    public async Task the_hub_rejects_a_connection_without_an_access_token()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var connection = SignalRDevice.BuildConnection(_factory, accessToken: null);

        // Act
        var exception = await Should.ThrowAsync<HttpRequestException>(() => connection.StartAsync(ct));

        // Assert
        exception.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
