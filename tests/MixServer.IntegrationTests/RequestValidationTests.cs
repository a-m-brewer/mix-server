using System.Net;
using System.Net.Http.Json;
using System.Text;

namespace MixServer.IntegrationTests;

// Bad input to handlers that had no validator: each case reached the handler and was silently accepted or failed
// with a 500. With the validator it is a 400 validation error before the handler does anything.
public sealed class RequestValidationTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _mix;

    public RequestValidationTests()
    {
        _mix = _factory.AddMediaFile("mix.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Theory]
    [InlineData("api/queue?startIndex=-1&endIndex=10")]
    [InlineData("api/queue?startIndex=10&endIndex=5")]
    [InlineData("api/queue?startIndex=5")]
    [InlineData("api/queue?endIndex=5")]
    public async Task get_queue_with_an_invalid_range_returns_400(string uri)
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);

        // Act
        var response = await device.Http.GetAsync(uri, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task get_queue_with_a_valid_range_returns_200()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);

        // Act
        var response = await device.Http.GetAsync("api/queue?startIndex=0&endIndex=10", ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Theory]
    [InlineData("-5")]
    [InlineData("1e300")]
    public async Task set_playing_with_an_invalid_current_time_returns_400(string currentTime)
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _mix }, ct);

        // Act
        var response = await device.Http.PostAsync("api/session/playing",
            Json($$"""{"playing":true,"currentTime":{{currentTime}}}"""), ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task update_device_capabilities_with_null_capabilities_returns_400()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);

        // Act
        var response = await device.Http.PostAsync("api/device/capabilities", Json("""{"capabilities":null}"""), ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("""{"tracklist":null}""")]
    [InlineData("""{"tracklist":{"cues":[null]}}""")]
    [InlineData("""{"tracklist":{"cues":[{"cue":"00:00:00","tracks":[null]}]}}""")]
    public async Task save_tracklist_with_a_malformed_tracklist_returns_400(string body)
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);
        await device.PostAsync("api/session", new { nodePath = _mix }, ct);

        // Act
        var response = await device.Http.PostAsync("api/tracklist", Json(body), ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task refresh_folder_with_a_relative_path_but_no_root_returns_400()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var device = await _factory.CreateDeviceClientAsync(ct);

        // Act
        var response = await device.Http.PostAsJsonAsync("api/node/refresh",
            new { nodePath = new { rootPath = (string?)null, relativePath = "some-folder" } }, ct);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    private static StringContent Json(string json) => new(json, Encoding.UTF8, "application/json");
}
