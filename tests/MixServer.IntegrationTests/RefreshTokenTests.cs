using System.Net;
using System.Net.Http.Json;

namespace MixServer.IntegrationTests;

/// <summary>POST api/user/refresh must only rotate the token pair it last issued to that user's device.</summary>
public sealed class RefreshTokenTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task refresh_with_the_current_token_pair_returns_a_new_pair()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var login = await LoginNewDeviceAsync(ct);

        // Act
        var response = await RefreshAsync(login.AccessToken, login.RefreshToken, login.DeviceId, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var refreshed = (await response.Content.ReadFromJsonAsync<TokenPairDto>(ct))!;
        refreshed.DeviceId.ShouldBe(login.DeviceId);
        refreshed.AccessToken.ShouldNotBeNullOrWhiteSpace();
        refreshed.RefreshToken.ShouldNotBe(login.RefreshToken);
    }

    [Fact]
    public async Task refresh_with_a_made_up_refresh_token_is_unauthorized()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var login = await LoginNewDeviceAsync(ct);

        // Act
        var response = await RefreshAsync(login.AccessToken, "made-up-refresh-token", login.DeviceId, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task refresh_with_another_devices_refresh_token_is_unauthorized()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var loginA = await LoginNewDeviceAsync(ct);
        var loginB = await LoginNewDeviceAsync(ct);

        // Act
        var response = await RefreshAsync(loginA.AccessToken, loginB.RefreshToken, loginA.DeviceId, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task refresh_with_an_already_rotated_pair_is_unauthorized_and_the_new_pair_still_works()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var login = await LoginNewDeviceAsync(ct);
        var first = await RefreshAsync(login.AccessToken, login.RefreshToken, login.DeviceId, ct);
        first.EnsureSuccessStatusCode();
        var rotated = (await first.Content.ReadFromJsonAsync<TokenPairDto>(ct))!;

        // Act
        var replay = await RefreshAsync(login.AccessToken, login.RefreshToken, login.DeviceId, ct);
        var next = await RefreshAsync(rotated.AccessToken, rotated.RefreshToken, rotated.DeviceId, ct);

        // Assert
        replay.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        next.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task refresh_for_a_deleted_device_is_unauthorized()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var deviceA = await _factory.CreateDeviceClientAsync(ct);
        var loginB = await LoginNewDeviceAsync(ct);
        (await deviceA.Http.DeleteAsync($"api/device/{loginB.DeviceId}", ct)).EnsureSuccessStatusCode();

        // Act
        var response = await RefreshAsync(loginB.AccessToken, loginB.RefreshToken, loginB.DeviceId, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task logging_in_again_after_a_rejected_refresh_issues_a_working_pair()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var login = await LoginNewDeviceAsync(ct);
        (await RefreshAsync(login.AccessToken, "made-up-refresh-token", login.DeviceId, ct))
            .StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        // Act
        var relogin = await LoginAsync(login.DeviceId, ct);
        var response = await RefreshAsync(relogin.AccessToken, relogin.RefreshToken, relogin.DeviceId, ct);

        // Assert
        relogin.DeviceId.ShouldBe(login.DeviceId);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    private async Task<TokenPairDto> LoginNewDeviceAsync(CancellationToken ct)
    {
        // Resets the initial user's temporary password once, so plain logins below get a full token pair.
        await _factory.CreateDeviceClientAsync(ct);

        return await LoginAsync(deviceId: null, ct);
    }

    private async Task<TokenPairDto> LoginAsync(Guid? deviceId, CancellationToken ct)
    {
        var response = await _factory.CreateClient().PostAsJsonAsync("api/user/login", new
        {
            username = MixServerFactory.InitialUsername,
            password = MixServerFactory.ResetPassword,
            deviceId
        }, ct);
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<TokenPairDto>(ct))!;
    }

    private Task<HttpResponseMessage> RefreshAsync(string accessToken, string refreshToken, Guid deviceId, CancellationToken ct) =>
        _factory.CreateClient().PostAsJsonAsync("api/user/refresh", new { accessToken, refreshToken, deviceId }, ct);
}
