using FluentValidation;
using MixServer.Domain.Streams.Models;

namespace MixServer.Application.Streams.Commands.ProcessTranscode;

public class TranscodeRequestValidator : AbstractValidator<TranscodeRequest>
{
    public TranscodeRequestValidator()
    {
        RuleFor(r => r.TranscodeId)
            .NotEmpty();

        // 0 means the default bitrate.
        RuleFor(r => r.Bitrate)
            .GreaterThanOrEqualTo(0);
    }
}
