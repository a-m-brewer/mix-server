using FluentValidation;

namespace MixServer.Application.Tracklists.Commands.SaveTracklist;

public class SaveTracklistCommandValidator : AbstractValidator<SaveTracklistCommand>
{
    public SaveTracklistCommandValidator()
    {
        RuleFor(r => r.Tracklist)
            .NotNull();

        // Writing the tags walks every cue and track, so a null one fails with a 500 halfway through.
        RuleForEach(r => r.Tracklist.Cues)
            .NotNull()
            .ChildRules(cue => cue.RuleForEach(c => c.Tracks).NotNull())
            .When(r => r.Tracklist is not null);
    }
}
