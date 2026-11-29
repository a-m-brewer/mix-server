using FluentValidation;

namespace MixServer.Application.Devices.Commands.UpdateDevicePlaybackCapabilities;

public class UpdateDevicePlaybackCapabilitiesCommandValidator : AbstractValidator<UpdateDevicePlaybackCapabilitiesCommand>
{
    public UpdateDevicePlaybackCapabilitiesCommandValidator()
    {
        RuleFor(r => r.Capabilities)
            .NotNull();
    }
}
