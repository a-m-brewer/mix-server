using Microsoft.Extensions.Logging.Abstractions;
using MixServer.Application.Devices.Commands.ReportBrowserDuration;
using MixServer.Application.FileExplorer.Converters;
using MixServer.Application.FileExplorer.Dtos;
using MixServer.Domain.Exceptions;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.FileExplorer.Models.Metadata;
using MixServer.Domain.FileExplorer.Services;
using MixServer.Domain.FileExplorer.Services.Caching;
using MixServer.Domain.Persistence;
using MixServer.Domain.Tracklists.Builders;
using MixServer.Domain.Tracklists.Dtos.Import;
using MixServer.Domain.Tracklists.Factories;
using MixServer.Domain.Users.Entities;
using MixServer.Domain.Users.Repositories;
using MixServer.Domain.Users.Services;
using MixServer.Infrastructure.Users.Repository;
using Moq;

namespace MixServer.UnitTests.Devices;

/// <summary>
/// A browser that reads a directly played file's duration far from the server's also seeks to the wrong place, so the
/// device stops being trusted with that mime type until a transcode exists.
/// </summary>
public sealed class ReportBrowserDurationCommandHandlerTests
{
    private const string MimeType = "audio/ogg";
    private const string UserId = "user-1";

    private static readonly Guid DeviceId = Guid.Parse("6f1c1c39-2b4f-4c2e-9d0e-3c1f4a6e9b01");

    private readonly NodePath _path = new("/media", "mix.opus");
    private readonly Device _device = new() { Id = DeviceId, BrowserName = "Mobile Safari", OsName = "iOS", Model = "iPhone" };
    private readonly MediaInfoCache _cache = new();
    private readonly Mock<IDeviceRepository> _deviceRepository = new();
    private readonly Mock<IDeviceTrackingService> _deviceTrackingService = new();
    private readonly Mock<ITagBuilderFactory> _tagBuilderFactory = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();

    public ReportBrowserDurationCommandHandlerTests()
    {
        _deviceRepository.Setup(r => r.SingleOrDefaultAsync(DeviceId, It.IsAny<CancellationToken>())).ReturnsAsync(_device);
    }

    [Fact]
    public async Task a_duration_far_from_the_servers_marks_the_mime_type_and_stops_trusting_the_devices_capability()
    {
        // Arrange
        CacheDuration(4086.4);

        // Act
        var response = await ReportAsync(3620.7);

        // Assert
        response.NewlyUnreliable.ShouldBeTrue();
        _device.UnreliableMimeTypes.ShouldBe([MimeType]);
        _deviceTrackingService.Verify(t => t.UpdateCapabilities(UserId, DeviceId,
            It.Is<Dictionary<string, bool>>(c => c.Count == 1 && !c[MimeType])));
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()));
    }

    [Theory]
    [InlineData(4086.4, 4086.5)]
    [InlineData(3600, 3635)]
    [InlineData(180, 181.9)]
    [InlineData(180, 178.1)]
    public async Task a_duration_within_the_tolerance_is_left_alone(double serverSeconds, double browserSeconds)
    {
        // Arrange
        CacheDuration(serverSeconds);

        // Act
        var response = await ReportAsync(browserSeconds);

        // Assert
        response.NewlyUnreliable.ShouldBeFalse();
        _device.UnreliableMimeTypes.ShouldBeEmpty();
        _deviceTrackingService.VerifyNoOtherCalls();
    }

    [Theory]
    [InlineData(3600, 3640)]
    [InlineData(3600, 3560)]
    [InlineData(180, 182.5)]
    [InlineData(4086.4, 4300)]
    public async Task a_duration_beyond_one_percent_and_two_seconds_is_marked(double serverSeconds, double browserSeconds)
    {
        // Arrange
        CacheDuration(serverSeconds);

        // Act
        var response = await ReportAsync(browserSeconds);

        // Assert
        response.NewlyUnreliable.ShouldBeTrue();
    }

    [Fact]
    public async Task a_mime_type_that_is_already_marked_is_not_reported_as_new_again()
    {
        // Arrange
        CacheDuration(4086.4);
        await ReportAsync(3620.7);
        _deviceTrackingService.Invocations.Clear();
        _unitOfWork.Invocations.Clear();

        // Act
        var response = await ReportAsync(3620.7);

        // Assert
        response.NewlyUnreliable.ShouldBeFalse();
        _device.UnreliableMimeTypes.ShouldBe([MimeType]);
        _deviceTrackingService.VerifyNoOtherCalls();
        _unitOfWork.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task media_info_missing_after_a_restart_is_read_from_the_files_tags()
    {
        // Arrange
        _tagBuilderFactory.Setup(f => f.CreateReadOnly(_path.AbsolutePath))
            .Returns(Mock.Of<IReadOnlyTagBuilder>(b => b.Duration == TimeSpan.FromSeconds(4086.4)));

        // Act
        var response = await ReportAsync(3620.7);

        // Assert
        response.NewlyUnreliable.ShouldBeTrue();
    }

    [Fact]
    public async Task a_file_whose_duration_the_server_cannot_read_is_left_alone()
    {
        // Arrange
        _tagBuilderFactory.Setup(f => f.CreateReadOnly(_path.AbsolutePath))
            .Returns(Mock.Of<IReadOnlyTagBuilder>(b => b.Duration == TimeSpan.Zero));

        // Act
        var response = await ReportAsync(3620.7);

        // Assert
        response.NewlyUnreliable.ShouldBeFalse();
        _device.UnreliableMimeTypes.ShouldBeEmpty();
    }

    [Fact]
    public async Task an_unknown_device_is_not_found()
    {
        // Arrange
        CacheDuration(4086.4);
        _deviceRepository.Setup(r => r.SingleOrDefaultAsync(DeviceId, It.IsAny<CancellationToken>())).ReturnsAsync((Device?)null);

        // Act / Assert
        await Should.ThrowAsync<NotFoundException>(() => ReportAsync(3620.7));
    }

    private void CacheDuration(double seconds) => _cache.AddOrReplace(
        [new MediaInfo { Bitrate = 128, Duration = TimeSpan.FromSeconds(seconds), Tracklist = new ImportTracklistDto(), Path = _path }]);

    private Task<ReportBrowserDurationResponse> ReportAsync(double browserSeconds)
    {
        var file = Mock.Of<IFileExplorerFileNodeWithEntity>(f => f.Path == _path && f.Metadata.MimeType == MimeType);
        var folderPersistenceService = Mock.Of<IFolderPersistenceService>(s =>
            s.GetFileAsync(_path, It.IsAny<CancellationToken>()) == Task.FromResult(file));
        var nodePathDtoConverter = Mock.Of<INodePathDtoConverter>(c => c.Convert(It.IsAny<NodePathRequestDto>()) == _path);

        var handler = new ReportBrowserDurationCommandHandler(
            Mock.Of<ICurrentDeviceRepository>(c => c.DeviceId == DeviceId),
            Mock.Of<ICurrentUserRepository>(c => c.CurrentUserId == UserId),
            _deviceRepository.Object,
            _deviceTrackingService.Object,
            folderPersistenceService,
            NullLogger<ReportBrowserDurationCommandHandler>.Instance,
            _cache,
            nodePathDtoConverter,
            _tagBuilderFactory.Object,
            _unitOfWork.Object,
            new ReportBrowserDurationCommandValidator());

        return handler.HandleAsync(
            new ReportBrowserDurationCommand
            {
                NodePath = new NodePathRequestDto { RootPath = "/media", RelativePath = "mix.opus" },
                Duration = browserSeconds
            },
            TestContext.Current.CancellationToken);
    }
}
