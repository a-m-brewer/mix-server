using FluentValidation;
using MixServer.Domain.FileExplorer.Models;

namespace MixServer.Application.FileExplorer.Commands.UpdateMediaMetadata;

public class UpdateMediaMetadataRequestValidator : AbstractValidator<UpdateMediaMetadataRequest>
{
    public UpdateMediaMetadataRequestValidator()
    {
        // An empty list is a valid no-op (a folder without media files).
        RuleFor(r => r.NodePaths)
            .NotNull();

        RuleForEach(r => r.NodePaths)
            .NotNull();
    }
}
