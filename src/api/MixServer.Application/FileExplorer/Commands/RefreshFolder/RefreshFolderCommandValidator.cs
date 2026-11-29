using FluentValidation;

namespace MixServer.Application.FileExplorer.Commands.RefreshFolder;

public class RefreshFolderCommandValidator : AbstractValidator<RefreshFolderCommand>
{
    public RefreshFolderCommandValidator()
    {
        // No node path, or an empty one, means the root; a relative path only makes sense under a root path.
        RuleFor(r => r.NodePath!.RootPath)
            .NotEmpty()
            .When(r => !string.IsNullOrEmpty(r.NodePath?.RelativePath))
            .WithMessage("RootPath is required when RelativePath is set");
    }
}
