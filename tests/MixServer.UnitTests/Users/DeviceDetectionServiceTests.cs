using Microsoft.Extensions.Primitives;
using MixServer.Domain.Users.Enums;
using MixServer.Infrastructure.Users.Repository;
using MixServer.Infrastructure.Users.Services;

namespace MixServer.UnitTests.Users;

public sealed class DeviceDetectionServiceTests
{
    private readonly DeviceDetectionService _service = new(new DeviceCacheRepository());

    [Fact]
    public void a_request_without_a_user_agent_is_detected_as_an_unknown_device()
    {
        // Arrange
        var headers = new Dictionary<string, StringValues> { ["Accept"] = "*/*" };

        // Act
        var device = _service.GetCurrentUsersDevice(headers);

        // Assert
        device.ClientType.ShouldBe(ClientType.Unknown);
        device.DeviceType.ShouldBe(DeviceType.Unknown);
        device.BrowserName.ShouldBeNull();
    }

    [Fact]
    public void a_browser_user_agent_is_detected_as_a_browser()
    {
        // Arrange
        var headers = new Dictionary<string, StringValues>
        {
            ["User-Agent"] = "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0"
        };

        // Act
        var device = _service.GetCurrentUsersDevice(headers);

        // Assert
        device.ClientType.ShouldBe(ClientType.Browser);
        device.BrowserName.ShouldBe("Firefox");
    }
}
