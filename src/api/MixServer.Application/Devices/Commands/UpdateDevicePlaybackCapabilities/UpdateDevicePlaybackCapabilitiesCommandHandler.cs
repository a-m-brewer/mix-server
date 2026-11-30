using FluentValidation;
using MixServer.Domain.Interfaces;
using MixServer.Domain.Users.Repositories;
using MixServer.Domain.Users.Services;
using MixServer.Infrastructure.Users.Repository;

namespace MixServer.Application.Devices.Commands.UpdateDevicePlaybackCapabilities;

public class UpdateDevicePlaybackCapabilitiesCommandHandler(
    ICurrentUserRepository currentUserRepository,
    ICurrentDeviceRepository currentDeviceRepository,
    IDeviceRepository deviceRepository,
    IDeviceTrackingService deviceTrackingService,
    IValidator<UpdateDevicePlaybackCapabilitiesCommand> validator)
    : ICommandHandler<UpdateDevicePlaybackCapabilitiesCommand>
{
    public async Task HandleAsync(UpdateDevicePlaybackCapabilitiesCommand request, CancellationToken cancellationToken = default)
    {
        await validator.ValidateAndThrowAsync(request, cancellationToken);

        var device = await deviceRepository.SingleOrDefaultAsync(currentDeviceRepository.DeviceId, cancellationToken);
        var unreliableMimeTypes = device?.UnreliableMimeTypes ?? [];

        // What the browser claims it can play is not trusted for mime types it has been seen to misread.
        var capabilities = request.Capabilities.ToDictionary(c => c.Key, c => c.Value && !unreliableMimeTypes.Contains(c.Key));

        deviceTrackingService.UpdateCapabilities(
            currentUserRepository.CurrentUserId,
            currentDeviceRepository.DeviceId,
            capabilities);
    }
}
