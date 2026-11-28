using System.Net;

namespace MixServer.IntegrationTests;

/// <summary>A deleted device's access token stops working immediately, not when it expires.</summary>
public sealed class DeletedDeviceTokenTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task deleted_device_b_gets_401_while_device_a_still_works()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var deviceA = await _factory.CreateDeviceClientAsync(ct);
        var deviceB = await _factory.CreateDeviceClientAsync(ct);
        (await deviceB.Http.GetAsync("api/device", ct)).StatusCode.ShouldBe(HttpStatusCode.OK);

        // Act
        (await deviceA.Http.DeleteAsync($"api/device/{deviceB.DeviceId}", ct)).EnsureSuccessStatusCode();

        // Assert
        (await deviceB.Http.GetAsync("api/device", ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await deviceA.Http.GetAsync("api/device", ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task deleted_device_cannot_connect_to_the_hub_with_its_old_token()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var deviceA = await _factory.CreateDeviceClientAsync(ct);
        var deviceB = await _factory.CreateDeviceClientAsync(ct);
        (await deviceA.Http.DeleteAsync($"api/device/{deviceB.DeviceId}", ct)).EnsureSuccessStatusCode();
        await using var connection = SignalRDevice.BuildConnection(_factory, deviceB.Http.DefaultRequestHeaders.Authorization!.Parameter);

        // Act
        var exception = await Should.ThrowAsync<HttpRequestException>(() => connection.StartAsync(ct));

        // Assert
        exception.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
