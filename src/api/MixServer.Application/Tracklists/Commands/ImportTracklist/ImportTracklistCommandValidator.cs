using FluentValidation;

namespace MixServer.Application.Tracklists.Commands.ImportTracklist;

public class ImportTracklistCommandValidator : AbstractValidator<ImportTracklistCommand>
{
    public ImportTracklistCommandValidator()
    {
        RuleFor(r => r.File)
            .NotNull();
    }
}
