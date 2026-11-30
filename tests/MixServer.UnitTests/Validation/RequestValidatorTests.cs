using FluentValidation.TestHelper;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Primitives;
using MixServer.Application.Devices.Commands.DetectDevice;
using MixServer.Application.Devices.Commands.ReportBrowserDuration;
using MixServer.Application.Devices.Commands.UpdateDevicePlaybackCapabilities;
using MixServer.Application.FileExplorer.Commands.RefreshFolder;
using MixServer.Application.FileExplorer.Commands.RemoveMediaMetadata;
using MixServer.Application.FileExplorer.Commands.UpdateMediaMetadata;
using MixServer.Application.FileExplorer.Dtos;
using MixServer.Application.Queueing.Queries.GetCurrentQueue;
using MixServer.Application.Sessions.Commands.SetPlaying;
using MixServer.Application.Streams.Commands.ProcessTranscode;
using MixServer.Application.Tracklists.Commands.ImportTracklist;
using MixServer.Application.Tracklists.Commands.SaveTracklist;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.Streams.Models;
using MixServer.Domain.Tracklists.Dtos.Import;
using MixServer.Domain.Users.Models;
using Moq;

namespace MixServer.UnitTests.Validation;

// Rules of the validators added for handlers that did not validate. The HTTP-level behaviour of the API-facing ones
// is covered by MixServer.IntegrationTests.RequestValidationTests; the channel-fed ones (DetectDevice,
// ProcessTranscode, Remove/UpdateMediaMetadata) are only reachable from background services, so they are tested here.
public class RequestValidatorTests
{
    [Theory]
    [InlineData(null, null, true)]
    [InlineData(0, 10, true)]
    [InlineData(-1, 10, false)]
    [InlineData(10, 10, false)]
    [InlineData(10, 5, false)]
    [InlineData(5, null, false)]
    [InlineData(null, 5, false)]
    public void get_current_queue_query_validator_checks_the_range(int? start, int? end, bool valid)
    {
        // Act
        var result = new GetCurrentQueueQueryValidator().TestValidate(new GetCurrentQueueQuery { StartIndex = start, EndIndex = end });

        // Assert
        result.IsValid.ShouldBe(valid);
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(3600.5, true)]
    [InlineData(-1, false)]
    [InlineData(1e300, false)]
    [InlineData(double.NaN, false)]
    public void set_playing_command_validator_checks_the_current_time(double currentTime, bool valid)
    {
        // Act
        var result = new SetPlayingCommandValidator().TestValidate(new SetPlayingCommand { Playing = true, CurrentTime = currentTime });

        // Assert
        result.IsValid.ShouldBe(valid);
    }

    [Fact]
    public void update_device_playback_capabilities_command_validator_rejects_null_capabilities()
    {
        // Act
        var result = new UpdateDevicePlaybackCapabilitiesCommandValidator()
            .TestValidate(new UpdateDevicePlaybackCapabilitiesCommand { Capabilities = null! });

        // Assert
        result.ShouldHaveValidationErrorFor(r => r.Capabilities);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void report_browser_duration_command_validator_rejects_a_duration_that_is_not_a_positive_number(double duration)
    {
        // Act
        var result = new ReportBrowserDurationCommandValidator()
            .TestValidate(new ReportBrowserDurationCommand { NodePath = new NodePathRequestDto(), Duration = duration });

        // Assert
        result.ShouldHaveValidationErrorFor(r => r.Duration);
    }

    [Fact]
    public void report_browser_duration_command_validator_accepts_a_positive_duration()
    {
        // Act
        var result = new ReportBrowserDurationCommandValidator()
            .TestValidate(new ReportBrowserDurationCommand { NodePath = new NodePathRequestDto(), Duration = 4086.4 });

        // Assert
        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public void save_tracklist_command_validator_accepts_a_tracklist_with_tracks()
    {
        // Arrange
        var command = new SaveTracklistCommand
        {
            Tracklist = new ImportTracklistDto { Cues = [new ImportCueDto { Tracks = [new ImportTrackDto { Name = "a", Artist = "b" }] }] }
        };

        // Act
        var result = new SaveTracklistCommandValidator().TestValidate(command);

        // Assert
        result.IsValid.ShouldBeTrue();
    }

    [Fact]
    public void save_tracklist_command_validator_rejects_null_cues_and_tracks()
    {
        // Arrange
        var validator = new SaveTracklistCommandValidator();

        // Act
        var nullTracklist = validator.TestValidate(new SaveTracklistCommand { Tracklist = null! });
        var nullCue = validator.TestValidate(new SaveTracklistCommand { Tracklist = new ImportTracklistDto { Cues = [null!] } });
        var nullTrack = validator.TestValidate(new SaveTracklistCommand
        {
            Tracklist = new ImportTracklistDto { Cues = [new ImportCueDto { Tracks = [null!] }] }
        });

        // Assert
        nullTracklist.ShouldHaveValidationErrorFor(r => r.Tracklist);
        nullCue.IsValid.ShouldBeFalse();
        nullTrack.IsValid.ShouldBeFalse();
    }

    [Fact]
    public void import_tracklist_command_validator_requires_a_file()
    {
        // Arrange
        var validator = new ImportTracklistCommandValidator();

        // Act
        var missing = validator.TestValidate(new ImportTracklistCommand { File = null! });
        var present = validator.TestValidate(new ImportTracklistCommand { File = Mock.Of<IFormFile>() });

        // Assert
        missing.ShouldHaveValidationErrorFor(r => r.File);
        present.IsValid.ShouldBeTrue();
    }

    [Theory]
    [InlineData(false, null, null, true)]
    [InlineData(true, null, null, true)]
    [InlineData(true, "", "", true)]
    [InlineData(true, "/media", "", true)]
    [InlineData(true, "/media", "folder", true)]
    [InlineData(true, null, "folder", false)]
    [InlineData(true, "", "folder", false)]
    public void refresh_folder_command_validator_requires_a_root_for_a_relative_path(
        bool hasNodePath, string? rootPath, string? relativePath, bool valid)
    {
        // Arrange
        var command = new RefreshFolderCommand
        {
            NodePath = hasNodePath ? new NodePathRequestDto { RootPath = rootPath, RelativePath = relativePath } : null
        };

        // Act
        var result = new RefreshFolderCommandValidator().TestValidate(command);

        // Assert
        result.IsValid.ShouldBe(valid);
    }

    [Fact]
    public void device_info_request_validator_requires_a_device_and_headers()
    {
        // Arrange
        var validator = new DeviceInfoRequestValidator();

        // Act
        var valid = validator.TestValidate(new DeviceInfoRequest { DeviceId = Guid.NewGuid(), Headers = new Dictionary<string, StringValues>() });
        var invalid = validator.TestValidate(new DeviceInfoRequest { DeviceId = Guid.Empty, Headers = null! });

        // Assert
        valid.IsValid.ShouldBeTrue();
        invalid.ShouldHaveValidationErrorFor(r => r.DeviceId);
        invalid.ShouldHaveValidationErrorFor(r => r.Headers);
    }

    [Theory]
    [InlineData(true, 0, true)]
    [InlineData(true, 192, true)]
    [InlineData(false, 192, false)]
    [InlineData(true, -1, false)]
    public void transcode_request_validator_checks_the_transcode_and_bitrate(bool hasId, int bitrate, bool valid)
    {
        // Act
        var result = new TranscodeRequestValidator().TestValidate(new TranscodeRequest(hasId ? Guid.NewGuid() : Guid.Empty, bitrate));

        // Assert
        result.IsValid.ShouldBe(valid);
    }

    [Fact]
    public void media_metadata_request_validators_accept_empty_lists_and_reject_null_paths()
    {
        // Arrange
        var path = new NodePath("/media", "mix.mp3");
        var remove = new RemoveMediaMetadataRequestValidator();
        var update = new UpdateMediaMetadataRequestValidator();

        // Act
        var results = new[]
        {
            (Expected: true, Actual: remove.TestValidate(new RemoveMediaMetadataRequest([])).IsValid),
            (Expected: true, Actual: remove.TestValidate(new RemoveMediaMetadataRequest([path])).IsValid),
            (Expected: false, Actual: remove.TestValidate(new RemoveMediaMetadataRequest(null!)).IsValid),
            (Expected: false, Actual: remove.TestValidate(new RemoveMediaMetadataRequest([path, null!])).IsValid),
            (Expected: true, Actual: update.TestValidate(new UpdateMediaMetadataRequest([])).IsValid),
            (Expected: true, Actual: update.TestValidate(new UpdateMediaMetadataRequest([path])).IsValid),
            (Expected: false, Actual: update.TestValidate(new UpdateMediaMetadataRequest(null!)).IsValid),
            (Expected: false, Actual: update.TestValidate(new UpdateMediaMetadataRequest([path, null!])).IsValid)
        };

        // Assert
        results.Select(r => r.Actual).ShouldBe(results.Select(r => r.Expected));
    }
}
