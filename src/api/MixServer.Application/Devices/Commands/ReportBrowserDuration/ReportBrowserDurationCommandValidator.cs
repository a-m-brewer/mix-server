using FluentValidation;

namespace MixServer.Application.Devices.Commands.ReportBrowserDuration;

public class ReportBrowserDurationCommandValidator : AbstractValidator<ReportBrowserDurationCommand>
{
    public ReportBrowserDurationCommandValidator()
    {
        RuleFor(r => r.NodePath)
            .NotNull();

        RuleFor(r => r.Duration)
            .Must(double.IsFinite)
            .GreaterThan(0);
    }
}
