using MixServer.Domain.Users.Models;

namespace MixServer.Domain.Users.Entities;

public class UserCredential
{
    public Guid Id { get; set; }

    public string AccessToken { get; set; } = string.Empty;
    public string RefreshToken { get; set; } = string.Empty;

    /// <summary>
    /// When <see cref="RefreshToken"/> stops being accepted. Null for credentials issued before expiries were stored:
    /// those are still accepted once, and that refresh (or the next login) stamps an expiry.
    /// </summary>
    public DateTime? RefreshTokenExpiresAt { get; set; }

    public string UserId { get; set; } = string.Empty;

    public Device Device { get; set; } = null!;
    public Guid DeviceId { get; set; }

    public void UpdateToken(IToken token, DateTime refreshTokenExpiresAt)
    {
        AccessToken = token.AccessToken;
        RefreshToken = token.RefreshToken;
        RefreshTokenExpiresAt = refreshTokenExpiresAt;
    }

    // No expiry recorded (legacy credential) is not expired, so the migration logs nobody out.
    public bool IsRefreshTokenExpired(DateTime utcNow) =>
        RefreshTokenExpiresAt.HasValue && RefreshTokenExpiresAt.Value <= utcNow;
}
