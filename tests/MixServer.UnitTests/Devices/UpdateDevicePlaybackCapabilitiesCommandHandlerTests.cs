using MixServer.Application.Devices.Commands.UpdateDevicePlaybackCapabilities;
using MixServer.Domain.Users.Entities;
using MixServer.Domain.Users.Repositories;
using MixServer.Domain.Users.Services;
using MixServer.Infrastructure.Users.Repository;
using Moq;

namespace MixServer.UnitTests.Devices;

/// <summary>The client reports what its browser claims to play on every connect, which must not undo a device's unreliable mime types.</summary>
public sealed class UpdateDevicePlaybackCapabilitiesCommandHandlerTests
{
    private const string UserId = "user-1";

    private static readonly Guid DeviceId = Guid.Parse("6f1c1c39-2b4f-4c2e-9d0e-3c1f4a6e9b01");

    private readonly Mock<IDeviceRepository> _deviceRepository = new();
    private readonly Mock<IDeviceTrackingService> _deviceTrackingService = new();

    [Fact]
    public async Task capabilities_the_browser_claims_for_an_unreliable_mime_type_are_reported_as_unsupported()
    {
        // Arrange
        var device = new Device { Id = DeviceId, UnreliableMimeTypes = ["audio/ogg"] };
        _deviceRepository.Setup(r => r.SingleOrDefaultAsync(DeviceId, It.IsAny<CancellationToken>())).ReturnsAsync(device);

        // Act
        await HandleAsync(new Dictionary<string, bool> { ["audio/ogg"] = true, ["audio/mpeg"] = true, ["audio/flac"] = false });

        // Assert
        _deviceTrackingService.Verify(t => t.UpdateCapabilities(UserId, DeviceId,
            It.Is<Dictionary<string, bool>>(c => !c["audio/ogg"] && c["audio/mpeg"] && !c["audio/flac"])));
    }

    [Fact]
    public async Task capabilities_pass_through_for_a_device_with_no_unreliable_mime_types()
    {
        // Arrange
        _deviceRepository.Setup(r => r.SingleOrDefaultAsync(DeviceId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Device { Id = DeviceId });

        // Act
        await HandleAsync(new Dictionary<string, bool> { ["audio/ogg"] = true });

        // Assert
        _deviceTrackingService.Verify(t => t.UpdateCapabilities(UserId, DeviceId,
            It.Is<Dictionary<string, bool>>(c => c["audio/ogg"])));
    }

    [Fact]
    public async Task capabilities_pass_through_when_the_device_record_is_not_found()
    {
        // Act
        await HandleAsync(new Dictionary<string, bool> { ["audio/ogg"] = true });

        // Assert
        _deviceTrackingService.Verify(t => t.UpdateCapabilities(UserId, DeviceId,
            It.Is<Dictionary<string, bool>>(c => c["audio/ogg"])));
    }

    private Task HandleAsync(Dictionary<string, bool> capabilities)
    {
        var handler = new UpdateDevicePlaybackCapabilitiesCommandHandler(
            Mock.Of<ICurrentUserRepository>(c => c.CurrentUserId == UserId),
            Mock.Of<ICurrentDeviceRepository>(c => c.DeviceId == DeviceId),
            _deviceRepository.Object,
            _deviceTrackingService.Object,
            new UpdateDevicePlaybackCapabilitiesCommandValidator());

        return handler.HandleAsync(
            new UpdateDevicePlaybackCapabilitiesCommand { Capabilities = capabilities },
            TestContext.Current.CancellationToken);
    }
}
