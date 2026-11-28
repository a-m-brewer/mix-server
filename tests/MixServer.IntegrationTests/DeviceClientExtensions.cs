using System.Net.Http.Json;

namespace MixServer.IntegrationTests;

public static class DeviceClientExtensions
{
    public static async Task<T> GetAsync<T>(this DeviceClient device, string uri, CancellationToken ct)
    {
        var response = await device.Http.GetAsync(uri, ct);
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<T>(ct))!;
    }

    public static async Task<T> PostAsync<T>(this DeviceClient device, string uri, object body, CancellationToken ct)
    {
        var response = await device.Http.PostAsJsonAsync(uri, body, ct);
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<T>(ct))!;
    }

    public static async Task PostAsync(this DeviceClient device, string uri, object body, CancellationToken ct)
    {
        (await device.Http.PostAsJsonAsync(uri, body, ct)).EnsureSuccessStatusCode();
    }

    /// <summary>Reads the server's current session without changing it (a client with no session syncing).</summary>
    public static async Task<SessionDto> ReadCurrentSessionAsync(this DeviceClient device, CancellationToken ct)
    {
        var sync = await device.PostAsync<SyncResponse>("api/session/sync",
            new { playbackSessionId = (Guid?)null, playing = false, currentTime = 0 }, ct);

        return sync.Session!;
    }
}
