using MixServer.SignalR;

namespace MixServer.IntegrationTests;

/// <summary>
/// A browser that reads a file's duration far from the server's is not trusted with that mime type again: the server
/// marks it against the device, tells the device's clients, and keeps it when the client reports its capabilities anew.
/// </summary>
public sealed class UnreliableMimeTypeTests : IAsyncDisposable
{
    private const string DeviceStateUpdated = nameof(ISignalRCallbackClient.DeviceStateUpdated);

    private readonly MixServerFactory _factory = new();
    private readonly MediaPath _mix;

    public UnreliableMimeTypeTests()
    {
        _mix = _factory.AddMediaFile("mix.mp3");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task a_duration_far_from_the_servers_marks_the_mime_type_and_the_devices_clients_see_it_unsupported()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var device = await SignalRDevice.ConnectAsync(_factory, ct);
        await device.DrainAsync(ct);

        // Act
        var response = await ReportAsync(device, 6000, ct);

        // Assert
        response.NewlyUnreliable.ShouldBeTrue();
        var state = await device.WaitForAsync<DeviceStateEvent>(DeviceStateUpdated,
            s => s.DeviceId == device.DeviceId && s.Capabilities["audio/mpeg"] == false, ct);
        state.Capabilities["audio/mpeg"].ShouldBeFalse();
    }

    [Fact]
    public async Task the_mark_survives_the_client_reporting_what_its_browser_claims_to_play_again()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var device = await SignalRDevice.ConnectAsync(_factory, ct);
        await ReportAsync(device, 6000, ct);
        await device.DrainAsync(ct);

        // Act
        await device.Device.PostAsync("api/device/capabilities",
            new { capabilities = new Dictionary<string, bool> { ["audio/mpeg"] = true } }, ct);

        // Assert
        var devices = await device.Device.GetAsync<DevicesResponse>("api/device", ct);
        devices.Devices.Single(d => d.Id == device.DeviceId).Capabilities["audio/mpeg"].ShouldBeFalse();
        await device.AssertNoEventAsync(DeviceStateUpdated, ct);
    }

    [Fact]
    public async Task reporting_the_same_mime_type_again_is_not_new_and_other_devices_are_not_affected()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var marked = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var other = await SignalRDevice.ConnectAsync(_factory, ct);
        await ReportAsync(marked, 6000, ct);

        // Act
        var again = await ReportAsync(marked, 6000, ct);

        // Assert
        again.NewlyUnreliable.ShouldBeFalse();
        var devices = await other.Device.GetAsync<DevicesResponse>("api/device", ct);
        devices.Devices.Single(d => d.Id == other.DeviceId).Capabilities["audio/mpeg"].ShouldBeTrue();
        devices.Devices.Single(d => d.Id == marked.DeviceId).Capabilities["audio/mpeg"].ShouldBeFalse();
    }

    [Fact]
    public async Task a_duration_matching_the_servers_leaves_the_device_alone()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var device = await SignalRDevice.ConnectAsync(_factory, ct);
        // Act
        var response = await ReportAsync(device, ServerDuration(), ct);

        // Assert
        response.NewlyUnreliable.ShouldBeFalse();
        var devices = await device.Device.GetAsync<DevicesResponse>("api/device", ct);
        devices.Devices.Single(d => d.Id == device.DeviceId).Capabilities["audio/mpeg"].ShouldBeTrue();
    }

    private Task<ReportBrowserDurationResponse> ReportAsync(SignalRDevice device, double browserSeconds, CancellationToken ct) =>
        device.Device.PostAsync<ReportBrowserDurationResponse>("api/device/browser-duration",
            new { nodePath = _mix, duration = browserSeconds }, ct);

    /// <summary>The duration the server reads from the file's tags.</summary>
    private double ServerDuration()
    {
        using var tags = TagLib.File.Create(Path.Join(_factory.MediaDirectory, "mix.mp3"));

        return tags.Properties.Duration.TotalSeconds;
    }
}
