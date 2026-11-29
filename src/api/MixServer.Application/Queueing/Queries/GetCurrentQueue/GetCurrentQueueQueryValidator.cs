using FluentValidation;

namespace MixServer.Application.Queueing.Queries.GetCurrentQueue;

public class GetCurrentQueueQueryValidator : AbstractValidator<GetCurrentQueueQuery>
{
    public GetCurrentQueueQueryValidator()
    {
        RuleFor(r => r.StartIndex)
            .GreaterThanOrEqualTo(0)
            .When(r => r.StartIndex.HasValue);

        RuleFor(r => r)
            .Must(r => r.StartIndex.HasValue == r.EndIndex.HasValue)
            .WithMessage("StartIndex and EndIndex must both be provided or both omitted");

        RuleFor(r => r)
            .Must(r => !r.StartIndex.HasValue || !r.EndIndex.HasValue || r.EndIndex > r.StartIndex)
            .WithMessage("EndIndex must be greater than StartIndex");
    }
}
