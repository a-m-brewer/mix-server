using FluentValidation;

namespace MixServer.Application.Sessions.Commands.SetPlaying;

public class SetPlayingCommandValidator : AbstractValidator<SetPlayingCommand>
{
    public SetPlayingCommandValidator()
    {
        // The handler converts it with TimeSpan.FromSeconds, which throws beyond TimeSpan.MaxValue.
        RuleFor(r => r.CurrentTime)
            .GreaterThanOrEqualTo(0)
            .LessThan(TimeSpan.MaxValue.TotalSeconds);
    }
}
