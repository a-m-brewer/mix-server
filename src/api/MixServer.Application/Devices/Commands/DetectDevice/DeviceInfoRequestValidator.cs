using FluentValidation;
using MixServer.Domain.Users.Models;

namespace MixServer.Application.Devices.Commands.DetectDevice;

public class DeviceInfoRequestValidator : AbstractValidator<DeviceInfoRequest>
{
    public DeviceInfoRequestValidator()
    {
        RuleFor(r => r.DeviceId)
            .NotEmpty();

        RuleFor(r => r.Headers)
            .NotNull();
    }
}
