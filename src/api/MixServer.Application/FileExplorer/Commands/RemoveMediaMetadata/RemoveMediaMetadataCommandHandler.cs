using FluentValidation;
using Microsoft.Extensions.Logging;
using MixServer.Domain.Callbacks;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.FileExplorer.Services.Caching;
using MixServer.Domain.Interfaces;

namespace MixServer.Application.FileExplorer.Commands.RemoveMediaMetadata;

public class RemoveMediaMetadataCommandHandler(
    ICallbackService callbackService,
    ILogger<RemoveMediaMetadataCommandHandler> logger,
    IMediaInfoCache mediaInfoCache,
    IValidator<RemoveMediaMetadataRequest> validator) : ICommandHandler<RemoveMediaMetadataRequest>
{
    public async Task HandleAsync(RemoveMediaMetadataRequest request, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(request, cancellationToken);

        mediaInfoCache.Remove(request.NodePaths);
        // Announce every path, not only cached ones: the read of a file deleted soon after it appeared may not have
        // finished yet, and clients may still show media info for it.
        await callbackService.MediaInfoRemoved(request.NodePaths);
    }
}
