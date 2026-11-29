using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using Microsoft.Data.Sqlite;

namespace MixServer.IntegrationTests;

/// <summary>
/// Refresh tokens expire Jwt:RefreshTokenLifetime (default 30 days, appsettings.json) after they were issued; login
/// and every refresh issue a new one with a new expiry. Time is controlled through <see cref="MixServerFactory.Clock"/>.
/// </summary>
public sealed class RefreshTokenExpiryTests : IAsyncDisposable
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromDays(30);

    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task login_stores_an_expiry_one_lifetime_from_now()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var before = _factory.Clock.UtcNow;

        // Act
        var login = await LoginNewDeviceAsync(ct);

        // Assert
        var after = _factory.Clock.UtcNow;
        var stored = await ReadCredentialAsync(login.DeviceId, ct);
        stored.RefreshToken.ShouldBe(login.RefreshToken);
        stored.ExpiresAt.ShouldNotBeNull();
        stored.ExpiresAt.Value.ShouldBeInRange(before + Lifetime, after + Lifetime);
    }

    [Fact]
    public async Task refresh_within_the_lifetime_succeeds_and_extends_the_expiry()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var login = await LoginNewDeviceAsync(ct);
        var loginExpiry = (await ReadCredentialAsync(login.DeviceId, ct)).ExpiresAt;
        _factory.Clock.Offset = Lifetime - TimeSpan.FromDays(1);
        var before = _factory.Clock.UtcNow;

        // Act
        var response = await RefreshAsync(login, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var refreshed = (await response.Content.ReadFromJsonAsync<TokenPairDto>(ct))!;
        var stored = await ReadCredentialAsync(login.DeviceId, ct);
        stored.RefreshToken.ShouldBe(refreshed.RefreshToken);
        stored.ExpiresAt.ShouldNotBeNull();
        stored.ExpiresAt.Value.ShouldBeGreaterThan(loginExpiry!.Value);
        stored.ExpiresAt.Value.ShouldBeInRange(before + Lifetime, _factory.Clock.UtcNow + Lifetime);
    }

    [Fact]
    public async Task refresh_after_the_lifetime_is_unauthorized_and_leaves_the_stored_token_unchanged()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var login = await LoginNewDeviceAsync(ct);
        var storedBefore = await ReadCredentialAsync(login.DeviceId, ct);
        _factory.Clock.Offset = Lifetime + TimeSpan.FromMinutes(1);

        // Act
        var response = await RefreshAsync(login, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await ReadCredentialAsync(login.DeviceId, ct)).ShouldBe(storedBefore);
    }

    [Fact]
    public async Task refresh_of_a_legacy_credential_without_an_expiry_succeeds_and_stamps_an_expiry()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var login = await LoginNewDeviceAsync(ct);
        await ExecuteAsync("UPDATE UserCredentials SET RefreshTokenExpiresAt = NULL WHERE DeviceId = $deviceId",
            login.DeviceId, ct);
        _factory.Clock.Offset = TimeSpan.FromDays(365);
        var before = _factory.Clock.UtcNow;

        // Act
        var response = await RefreshAsync(login, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var stored = await ReadCredentialAsync(login.DeviceId, ct);
        stored.ExpiresAt.ShouldNotBeNull();
        stored.ExpiresAt.Value.ShouldBeInRange(before + Lifetime, _factory.Clock.UtcNow + Lifetime);
    }

    private async Task<TokenPairDto> LoginNewDeviceAsync(CancellationToken ct)
    {
        // Resets the initial user's temporary password once, so the plain login below gets a full token pair.
        await _factory.CreateDeviceClientAsync(ct);

        var response = await _factory.CreateClient().PostAsJsonAsync("api/user/login", new
        {
            username = MixServerFactory.InitialUsername,
            password = MixServerFactory.ResetPassword
        }, ct);
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<TokenPairDto>(ct))!;
    }

    private Task<HttpResponseMessage> RefreshAsync(TokenPairDto pair, CancellationToken ct) =>
        _factory.CreateClient().PostAsJsonAsync("api/user/refresh",
            new { accessToken = pair.AccessToken, refreshToken = pair.RefreshToken, deviceId = pair.DeviceId }, ct);

    private async Task<StoredCredential> ReadCredentialAsync(Guid deviceId, CancellationToken ct)
    {
        await using var connection = new SqliteConnection($"Data Source={_factory.DatabasePath}");
        await connection.OpenAsync(ct);
        await using var command = connection.CreateCommand();
        command.CommandText =
            "SELECT RefreshToken, RefreshTokenExpiresAt FROM UserCredentials WHERE DeviceId = $deviceId";
        command.Parameters.AddWithValue("$deviceId", deviceId.ToString().ToUpperInvariant());
        await using var reader = await command.ExecuteReaderAsync(ct);
        (await reader.ReadAsync(ct)).ShouldBeTrue($"no credential stored for device {deviceId}");

        var expiresAt = reader.IsDBNull(1)
            ? (DateTime?)null
            : DateTime.Parse(reader.GetString(1), CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);

        return new StoredCredential(reader.GetString(0), expiresAt);
    }

    private async Task ExecuteAsync(string sql, Guid deviceId, CancellationToken ct)
    {
        await using var connection = new SqliteConnection($"Data Source={_factory.DatabasePath}");
        await connection.OpenAsync(ct);
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.Parameters.AddWithValue("$deviceId", deviceId.ToString().ToUpperInvariant());
        (await command.ExecuteNonQueryAsync(ct)).ShouldBe(1);
    }

    private sealed record StoredCredential(string RefreshToken, DateTime? ExpiresAt);
}
