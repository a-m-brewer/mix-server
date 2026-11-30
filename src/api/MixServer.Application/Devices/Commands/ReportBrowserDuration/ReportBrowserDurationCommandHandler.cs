using FluentValidation;
using Microsoft.Extensions.Logging;
using MixServer.Application.FileExplorer.Converters;
using MixServer.Domain.Exceptions;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.FileExplorer.Services;
using MixServer.Domain.FileExplorer.Services.Caching;
using MixServer.Domain.Interfaces;
using MixServer.Domain.Persistence;
using MixServer.Domain.Tracklists.Factories;
using MixServer.Domain.Users.Entities;
using MixServer.Domain.Users.Repositories;
using MixServer.Domain.Users.Services;
using MixServer.Infrastructure.Users.Repository;

namespace MixServer.Application.Devices.Commands.ReportBrowserDuration;

/// <summary>
/// A browser that plays a file directly but reports another duration than the server knows also seeks to the wrong
/// place (Safari does for Ogg Opus, WebKit bug 293310). Such a mime type is treated as unsupported for that device.
/// </summary>
public class ReportBrowserDurationCommandHandler(
    ICurrentDeviceRepository currentDeviceRepository,
    ICurrentUserRepository currentUserRepository,
    IDeviceRepository deviceRepository,
    IDeviceTrackingService deviceTrackingService,
    IFolderPersistenceService folderPersistenceService,
    ILogger<ReportBrowserDurationCommandHandler> logger,
    IMediaInfoCache mediaInfoCache,
    INodePathDtoConverter nodePathDtoConverter,
    ITagBuilderFactory tagBuilderFactory,
    IUnitOfWork unitOfWork,
    IValidator<ReportBrowserDurationCommand> validator)
    : ICommandHandler<ReportBrowserDurationCommand, ReportBrowserDurationResponse>
{
    // A good file's browser and server durations differ by well under a second, but Safari reads Ogg Opus 6-12% off.
    // One percent is still 40 s at the end of a long mix and stays above ordinary rounding; two seconds keeps short
    // tracks from tripping it.
    private const double MaxDifferenceRatio = 0.01;
    private const double MaxDifferenceSeconds = 2;

    public async Task<ReportBrowserDurationResponse> HandleAsync(ReportBrowserDurationCommand request, CancellationToken cancellationToken = default)
    {
        await validator.ValidateAndThrowAsync(request, cancellationToken);

        var file = await folderPersistenceService.GetFileAsync(nodePathDtoConverter.Convert(request.NodePath), cancellationToken);

        var serverDuration = GetServerDuration(file.Path).TotalSeconds;

        if (serverDuration <= 0 || Math.Abs(request.Duration - serverDuration) <= Math.Max(MaxDifferenceSeconds, serverDuration * MaxDifferenceRatio))
        {
            return new ReportBrowserDurationResponse { NewlyUnreliable = false };
        }

        var device = await deviceRepository.SingleOrDefaultAsync(currentDeviceRepository.DeviceId, cancellationToken)
                     ?? throw new NotFoundException(nameof(Device), currentDeviceRepository.DeviceId);

        var mimeType = file.Metadata.MimeType;

        if (!device.MarkMimeTypeUnreliable(mimeType))
        {
            return new ReportBrowserDurationResponse { NewlyUnreliable = false };
        }

        logger.LogWarning(
            "Device: {DeviceId} ({Brand} {Model} {OsName} {OsVersion} {BrowserName}) reads {Path} ({MimeType}) as {BrowserDuration:F1}s " +
            "but the server knows {ServerDuration:F1}s ({Difference:+0.0;-0.0}%): treating {MimeType} as not directly playable for it",
            device.Id,
            device.Brand,
            device.Model,
            device.OsName,
            device.OsVersion,
            device.BrowserName,
            file.Path.AbsolutePath,
            mimeType,
            request.Duration,
            serverDuration,
            (request.Duration - serverDuration) / serverDuration * 100,
            mimeType);

        // The client sends its capabilities again on every connect: the override is applied there too.
        deviceTrackingService.UpdateCapabilities(
            currentUserRepository.CurrentUserId,
            device.Id,
            new Dictionary<string, bool> { [mimeType] = false });

        await unitOfWork.SaveChangesAsync(cancellationToken);

        return new ReportBrowserDurationResponse { NewlyUnreliable = true };
    }

    private TimeSpan GetServerDuration(NodePath path)
    {
        if (mediaInfoCache.TryGet(path, out var mediaInfo))
        {
            return mediaInfo.Duration;
        }

        // Media info is kept in memory and filled when a folder is loaded, so it can be missing after a restart.
        using var tagBuilder = tagBuilderFactory.CreateReadOnly(path.AbsolutePath);
        return tagBuilder.Duration;
    }
}
