using FluentValidation;
using MixServer.Domain.Interfaces;
using MixServer.Domain.Users.Repositories;
using MixServer.Domain.Users.Services;
using MixServer.Infrastructure.Users.Repository;

namespace MixServer.Application.Devices.Commands.UpdateDevicePlaybackCapabilities;

public class UpdateDevicePlaybackCapabilitiesCommandHandler(
    ICurrentUserRepository currentUserRepository,
    ICurrentDeviceRepository currentDeviceRepository,
    IDeviceTrackingService deviceTrackingService,
    IValidator<UpdateDevicePlaybackCapabilitiesCommand> validator)
    : ICommandHandler<UpdateDevicePlaybackCapabilitiesCommand>
{
    public async Task HandleAsync(UpdateDevicePlaybackCapabilitiesCommand request, CancellationToken cancellationToken = default)
    {
        await validator.ValidateAndThrowAsync(request, cancellationToken);

        deviceTrackingService.UpdateCapabilities(
            currentUserRepository.CurrentUserId,
            currentDeviceRepository.DeviceId,
            request.Capabilities);
    }
}
