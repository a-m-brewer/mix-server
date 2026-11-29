namespace MixServer.Infrastructure.Users.Settings;

public class JwtSettings
{
    public string SecurityKey { get; set; } = string.Empty;
    public string ValidIssuer { get; set; } = string.Empty;
    public int ExpiryInMinutes { get; set; }

    /// <summary>How long a refresh token is accepted after it was issued (login or refresh).</summary>
    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);
}
