using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace MixServer.IntegrationTests;

public sealed class StreamingTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _mix;

    public StreamingTests()
    {
        _mix = _factory.AddMediaFile("mix.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task direct_stream_range_request_returns_206_with_the_requested_bytes()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var session = (await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct)).Session!;
        var fileBytes = await File.ReadAllBytesAsync(Path.Join(_mix.RootPath, _mix.RelativePath), ct);
        var request = new HttpRequestMessage(HttpMethod.Get, StreamUri(session, device));
        request.Headers.Range = new RangeHeaderValue(100, 299);

        // Act
        var response = await _factory.CreateClient().SendAsync(request, ct);
        var body = await response.Content.ReadAsByteArrayAsync(ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.PartialContent);
        response.Content.Headers.ContentType?.MediaType.ShouldBe("audio/mpeg");
        response.Content.Headers.ContentRange?.ToString().ShouldBe($"bytes 100-299/{fileBytes.Length}");
        body.ShouldBe(fileBytes[100..300]);
    }

    [Fact]
    public async Task stream_with_a_wrong_key_returns_401()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        var session = (await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct)).Session!;
        var forged = session with { StreamKey = session.StreamKey with { Key = "not-the-key" } };

        // Act
        var response = await _factory.CreateClient().GetAsync(StreamUri(forged, device), ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    [Trait("Category", "ffmpeg")]
    public async Task device_without_mp3_support_streams_an_hls_transcode_produced_by_ffmpeg()
    {
        RequireFfmpeg();

        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct, canPlayMpeg: false);
        var anonymous = _factory.CreateClient();
        (await device.Http.PostAsJsonAsync("api/transcode", new { nodePath = _mix }, ct))
            .StatusCode.ShouldBe(HttpStatusCode.Accepted);
        await WaitForTranscodeCompletedAsync(device, ct);
        var session = (await device.PostAsync<CurrentSessionUpdatedDto>("api/session", new { nodePath = _mix }, ct)).Session!;

        // Act
        var playlistResponse = await anonymous.GetAsync(StreamUri(session, device), ct);
        var playlist = await playlistResponse.Content.ReadAsStringAsync(ct);
        var segmentName = playlist.Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.EndsWith(".ts"));
        var segmentResponse = segmentName is null ? null : await anonymous.GetAsync($"api/stream/{segmentName}", ct);
        var segment = segmentResponse is null ? [] : await segmentResponse.Content.ReadAsByteArrayAsync(ct);

        // Assert
        playlistResponse.StatusCode.ShouldBe(HttpStatusCode.OK);
        playlist.ShouldStartWith("#EXTM3U");
        playlist.ShouldContain("#EXT-X-ENDLIST");
        segmentName.ShouldNotBeNull();
        segmentResponse!.StatusCode.ShouldBe(HttpStatusCode.OK);
        segment.ShouldNotBeEmpty();
    }

    private static string StreamUri(SessionDto session, DeviceClient device) =>
        $"api/stream/{session.Id}?key={Uri.EscapeDataString(session.StreamKey.Key)}" +
        $"&expires={session.StreamKey.Expires.ToString("R", CultureInfo.InvariantCulture)}&deviceId={device.DeviceId}";

    // Observable condition: the file explorer reports the transcode as completed. Polls; never a fixed sleep.
    private async Task WaitForTranscodeCompletedAsync(DeviceClient device, CancellationToken ct)
    {
        var uri = $"api/node?rootPath={Uri.EscapeDataString(_mix.RootPath)}&relativePath=";
        var deadline = DateTime.UtcNow.AddSeconds(60);
        string? status = null;
        while (DateTime.UtcNow < deadline)
        {
            var folder = JsonNode.Parse(await device.Http.GetStringAsync(uri, ct))!;
            status = folder["children"]!.AsArray()
                .Single(c => (string?)c!["path"]!["relativePath"] == _mix.RelativePath)!["metadata"]!["transcodeStatus"]!
                .GetValue<string>();
            if (status == "Completed")
            {
                return;
            }

            await Task.Delay(TimeSpan.FromMilliseconds(100), ct);
        }

        throw new TimeoutException($"Transcode of {_mix.RelativePath} did not complete within 60s (last status: {status})");
    }

    // Locally a missing ffmpeg skips loudly; in CI it must fail so the transcode path is never silently untested.
    private static void RequireFfmpeg()
    {
        var onPath = (Environment.GetEnvironmentVariable("PATH") ?? string.Empty)
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Any(dir => File.Exists(Path.Join(dir, "ffmpeg")) || File.Exists(Path.Join(dir, "ffmpeg.exe")));
        if (onPath)
        {
            return;
        }

        var inCi = string.Equals(Environment.GetEnvironmentVariable("CI"), "true", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(Environment.GetEnvironmentVariable("GITHUB_ACTIONS"), "true", StringComparison.OrdinalIgnoreCase);
        if (inCi)
        {
            Assert.Fail("ffmpeg not found on PATH; CI must install it so the transcode tests run");
        }

        Assert.Skip("ffmpeg not found on PATH; install it to run transcode tests");
    }
}
