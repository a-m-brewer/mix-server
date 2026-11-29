using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace MixServer.IntegrationTests;

/// <summary>
/// Access tokens expire Jwt:ExpiryInMinutes (5 in <see cref="MixServerFactory"/>) after they were issued, measured on
/// the server's clock (<see cref="MixServerFactory.Clock"/>).
/// </summary>
public sealed class AccessTokenExpiryTests : IAsyncDisposable
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(5);

    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task login_issues_an_access_token_that_expires_one_lifetime_after_the_server_clock()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await _factory.CreateDeviceClientAsync(ct);
        _factory.Clock.Offset = TimeSpan.FromDays(365);
        var before = _factory.Clock.UtcNow;

        // Act
        var response = await _factory.CreateClient().PostAsJsonAsync("api/user/login", new
        {
            username = MixServerFactory.InitialUsername,
            password = MixServerFactory.ResetPassword
        }, ct);

        // Assert
        response.EnsureSuccessStatusCode();
        var after = _factory.Clock.UtcNow;
        var pair = (await response.Content.ReadFromJsonAsync<TokenPairDto>(ct))!;
        var expires = ReadExpiry(pair.AccessToken);
        expires.ShouldBeInRange(TruncateToSeconds(before + Lifetime), after + Lifetime);
    }

    private static DateTime ReadExpiry(string jwt)
    {
        var payload = jwt.Split('.')[1].Replace('-', '+').Replace('_', '/');
        payload = payload.PadRight(payload.Length + ((4 - (payload.Length % 4)) % 4), '=');
        using var json = JsonDocument.Parse(Encoding.UTF8.GetString(Convert.FromBase64String(payload)));

        return DateTimeOffset.FromUnixTimeSeconds(json.RootElement.GetProperty("exp").GetInt64()).UtcDateTime;
    }

    private static DateTime TruncateToSeconds(DateTime value) =>
        new(value.Ticks - (value.Ticks % TimeSpan.TicksPerSecond), value.Kind);
}
