using MixServer.Domain.Users.Entities;

namespace MixServer.UnitTests.Devices;

public sealed class DeviceTests
{
    [Fact]
    public void marking_a_mime_type_unreliable_succeeds_once()
    {
        // Arrange
        var device = new Device();

        // Act
        var first = device.MarkMimeTypeUnreliable("audio/ogg");
        var second = device.MarkMimeTypeUnreliable("audio/ogg");
        var other = device.MarkMimeTypeUnreliable("audio/mpeg");

        // Assert
        first.ShouldBeTrue();
        second.ShouldBeFalse();
        other.ShouldBeTrue();
        device.UnreliableMimeTypes.ShouldBe(["audio/ogg", "audio/mpeg"]);
    }
}
