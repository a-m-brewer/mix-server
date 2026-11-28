using Microsoft.Extensions.Logging.Abstractions;
using MixServer.Domain.Exceptions;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.Sessions.Entities;
using MixServer.Domain.Sessions.Enums;
using MixServer.Domain.Sessions.Models;
using Moq;

namespace MixServer.UnitTests.Sessions;

public sealed class PlaybackStateTests
{
    private const string UserId = "user-1";

    private static readonly Guid SessionId = Guid.NewGuid();
    private static readonly Guid PlayingDevice = Guid.NewGuid();
    private static readonly Guid OtherDevice = Guid.NewGuid();
    private static readonly NodePath Mix = new("/music", "mix.mp3");

    private readonly List<AudioPlayerStateUpdateType> _events = [];

    [Fact]
    public void constructor_mirrors_the_session_state()
    {
        // Arrange
        var lastDevice = Guid.NewGuid();
        var session = Session(deviceId: PlayingDevice, playing: true, currentTime: TimeSpan.FromSeconds(42));
        session.SetupGet(s => s.LastPlaybackDeviceId).Returns(lastDevice);

        // Act
        var state = new PlaybackState(session.Object, NullLogger<PlaybackState>.Instance) { NodePath = Mix };

        // Assert
        state.UserId.ShouldBe(UserId);
        state.SessionId.ShouldBe(SessionId);
        state.DeviceId.ShouldBe(PlayingDevice);
        state.LastPlaybackDeviceId.ShouldBe(lastDevice);
        state.Playing.ShouldBeTrue();
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(42));
        state.NodePath.ShouldBe(Mix);
    }

    [Fact]
    public void constructor_without_a_last_playback_device_uses_the_session_device()
    {
        // Arrange
        var session = Session(deviceId: PlayingDevice);

        // Act
        var state = new PlaybackState(session.Object, NullLogger<PlaybackState>.Instance) { NodePath = Mix };

        // Assert
        state.LastPlaybackDeviceId.ShouldBe(PlayingDevice);
    }

    [Fact]
    public void setting_a_device_then_clearing_it_keeps_that_device_as_the_last_playback_device()
    {
        // Arrange
        var state = CreateState(deviceId: null);

        // Act
        state.DeviceId = PlayingDevice;
        var lastWhileSet = state.LastPlaybackDeviceId;
        state.DeviceId = null;

        // Assert
        lastWhileSet.ShouldBe(PlayingDevice);
        state.DeviceId.ShouldBeNull();
        state.LastPlaybackDeviceId.ShouldBe(PlayingDevice);
    }

    [Fact]
    public void device_id_or_throw_returns_the_device_when_one_is_set()
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice);

        // Act
        var deviceId = state.DeviceIdOrThrow;

        // Assert
        state.HasDevice.ShouldBeTrue();
        deviceId.ShouldBe(PlayingDevice);
    }

    [Fact]
    public void device_id_or_throw_without_a_device_throws_invalid_request()
    {
        // Arrange
        var state = CreateState(deviceId: null);

        // Act
        var act = () => { _ = state.DeviceIdOrThrow; };

        // Assert
        state.HasDevice.ShouldBeFalse();
        act.ShouldThrow<InvalidRequestException>();
    }

    [Fact]
    public void set_playing_updates_playing_and_current_time_and_raises_playing_once()
    {
        // Arrange
        var state = CreateState(playing: false);

        // Act
        state.SetPlaying(true, TimeSpan.FromSeconds(10));

        // Assert
        state.Playing.ShouldBeTrue();
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(10));
        _events.ShouldBe([AudioPlayerStateUpdateType.Playing]);
    }

    [Fact]
    public void set_playing_without_raising_events_updates_state_and_raises_nothing()
    {
        // Arrange
        var state = CreateState(playing: false);

        // Act
        state.SetPlaying(true, TimeSpan.FromSeconds(10), raiseEvents: false);

        // Assert
        state.Playing.ShouldBeTrue();
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(10));
        _events.ShouldBeEmpty();
    }

    [Fact]
    public void seek_updates_current_time_and_raises_seek()
    {
        // Arrange
        var state = CreateState(currentTime: TimeSpan.FromSeconds(5));

        // Act
        state.Seek(TimeSpan.FromMinutes(30));

        // Assert
        state.CurrentTime.ShouldBe(TimeSpan.FromMinutes(30));
        _events.ShouldBe([AudioPlayerStateUpdateType.Seek]);
    }

    [Fact]
    public void update_current_time_from_the_playing_device_while_playing_updates_it_and_raises_current_time()
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice, playing: true, currentTime: TimeSpan.FromSeconds(5));

        // Act
        state.UpdateAudioPlayerCurrentTime(PlayingDevice, TimeSpan.FromSeconds(6));

        // Assert
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(6));
        _events.ShouldBe([AudioPlayerStateUpdateType.CurrentTime]);
    }

    [Theory]
    [InlineData(true, true)]
    [InlineData(false, false)]
    public void update_current_time_from_another_device_or_while_paused_throws_and_leaves_state_unchanged(
        bool fromOtherDevice,
        bool playing)
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice, playing: playing, currentTime: TimeSpan.FromSeconds(5));

        // Act
        var act = () => state.UpdateAudioPlayerCurrentTime(
            fromOtherDevice ? OtherDevice : PlayingDevice,
            TimeSpan.FromSeconds(6));

        // Assert
        act.ShouldThrow<InvalidRequestException>();
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(5));
        state.Playing.ShouldBe(playing);
        state.DeviceId.ShouldBe(PlayingDevice);
        _events.ShouldBeEmpty();
    }

    [Fact]
    public void handle_device_disconnected_for_the_current_device_stops_playback_and_raises_playing_once()
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice, playing: true);

        // Act
        state.HandleDeviceDisconnected(PlayingDevice);

        // Assert
        state.DeviceId.ShouldBeNull();
        state.Playing.ShouldBeFalse();
        _events.ShouldBe([AudioPlayerStateUpdateType.Playing]);
    }

    [Fact]
    public void handle_device_disconnected_for_another_device_changes_nothing_and_raises_nothing()
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice, playing: true);

        // Act
        state.HandleDeviceDisconnected(OtherDevice);

        // Assert
        state.DeviceId.ShouldBe(PlayingDevice);
        state.Playing.ShouldBeTrue();
        _events.ShouldBeEmpty();
    }

    [Fact]
    public void clear_session_clears_session_id_node_path_and_current_time()
    {
        // Arrange
        var state = CreateState(currentTime: TimeSpan.FromSeconds(42));

        // Act
        state.ClearSession();

        // Assert
        state.SessionId.ShouldBeNull();
        state.NodePath.ShouldBeNull();
        state.CurrentTime.ShouldBe(TimeSpan.Zero);
    }

    [Fact]
    public void update_without_events_with_another_users_session_throws_and_changes_nothing()
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice, playing: true, currentTime: TimeSpan.FromSeconds(5));
        var otherUsersSession = Session(
            userId: "user-2",
            sessionId: Guid.NewGuid(),
            deviceId: OtherDevice,
            playing: false,
            currentTime: TimeSpan.FromSeconds(99));

        // Act
        var act = () => state.UpdateWithoutEvents(otherUsersSession.Object, new NodePath("/music", "other.mp3"), true);

        // Assert
        act.ShouldThrow<InvalidRequestException>();
        state.SessionId.ShouldBe(SessionId);
        state.DeviceId.ShouldBe(PlayingDevice);
        state.NodePath.ShouldBe(Mix);
        state.Playing.ShouldBeTrue();
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(5));
        _events.ShouldBeEmpty();
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public void update_without_events_copies_the_session_and_only_copies_playing_when_asked(
        bool includePlaying,
        bool expectedPlaying)
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice, playing: true, currentTime: TimeSpan.FromSeconds(5));
        var newSessionId = Guid.NewGuid();
        var newNodePath = new NodePath("/music", "next.mp3");
        var newSession = Session(
            sessionId: newSessionId,
            deviceId: OtherDevice,
            playing: false,
            currentTime: TimeSpan.FromSeconds(99));

        // Act
        state.UpdateWithoutEvents(newSession.Object, newNodePath, includePlaying);

        // Assert
        state.SessionId.ShouldBe(newSessionId);
        state.DeviceId.ShouldBe(OtherDevice);
        state.NodePath.ShouldBe(newNodePath);
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(99));
        state.Playing.ShouldBe(expectedPlaying);
        _events.ShouldBeEmpty();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void update_without_events_records_the_new_device_as_the_last_playback_device_and_keeps_it_when_cleared(
        bool newSessionHasDevice)
    {
        // Arrange
        var state = CreateState(deviceId: null);
        state.DeviceId = PlayingDevice;
        var expectedLastDevice = newSessionHasDevice ? OtherDevice : PlayingDevice;
        var newSession = Session(deviceId: newSessionHasDevice ? OtherDevice : null);

        // Act
        state.UpdateWithoutEvents(newSession.Object, Mix, includePlaying: true);

        // Assert
        state.LastPlaybackDeviceId.ShouldBe(expectedLastDevice);
    }

    [Fact]
    public async Task wait_for_pause_blocks_until_another_thread_pauses_playback()
    {
        // Arrange
        var state = CreateState(deviceId: PlayingDevice, playing: true);
        state.SetWaitingForPause();
        var waiting = Task.Run(state.WaitForPause, TestContext.Current.CancellationToken);
        await Task.WhenAny(waiting, Task.Delay(TimeSpan.FromMilliseconds(100), TestContext.Current.CancellationToken));
        var completedBeforePause = waiting.IsCompleted;

        // Act
        await Task.Run(() => state.SetPlaying(false, TimeSpan.FromSeconds(7)), TestContext.Current.CancellationToken);
        await waiting.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);

        // Assert
        completedBeforePause.ShouldBeFalse();
        state.Playing.ShouldBeFalse();
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(7));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task a_request_waiting_for_pause_is_released_only_after_the_pause_event_is_raised(bool byDisconnect)
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var state = CreateState(deviceId: PlayingDevice, playing: true);
        state.SetWaitingForPause();
        // What RequestPlaybackCommandHandler does once the pause arrives: hand playback to the requesting device.
        var handover = Task.Run(() =>
        {
            state.WaitForPause();
            state.DeviceId = OtherDevice;
        }, ct);
        Guid? deviceIdWhenRaised = Guid.Empty;
        state.AudioPlayerStateUpdated += (_, _) =>
        {
            // Give a released handover every chance to run first (bounded; it cannot finish if not released).
            handover.Wait(TimeSpan.FromSeconds(2), ct);
            deviceIdWhenRaised = state.DeviceId;
        };

        // Act
        if (byDisconnect)
        {
            state.HandleDeviceDisconnected(PlayingDevice);
        }
        else
        {
            state.SetPlaying(false, TimeSpan.FromSeconds(42));
        }

        await handover.WaitAsync(TimeSpan.FromSeconds(5), ct);

        // Assert
        // The event is routed and built from the state it reports, so the handover must not have happened yet.
        deviceIdWhenRaised.ShouldBe(byDisconnect ? null : PlayingDevice);
        state.DeviceId.ShouldBe(OtherDevice);
    }

    [Fact]
    public void set_playing_with_a_throwing_event_handler_does_not_propagate_the_exception()
    {
        // Arrange
        var state = CreateState(playing: false);
        state.AudioPlayerStateUpdated += (_, _) => throw new InvalidOperationException("handler failed");

        // Act
        var act = () => state.SetPlaying(true, TimeSpan.FromSeconds(3));

        // Assert
        act.ShouldNotThrow();
        state.Playing.ShouldBeTrue();
        state.CurrentTime.ShouldBe(TimeSpan.FromSeconds(3));
    }

    private PlaybackState CreateState(
        Guid? deviceId = null,
        bool playing = false,
        TimeSpan currentTime = default)
    {
        var state = new PlaybackState(
            Session(deviceId: deviceId, playing: playing, currentTime: currentTime).Object,
            NullLogger<PlaybackState>.Instance)
        {
            NodePath = Mix
        };
        state.AudioPlayerStateUpdated += (_, type) => _events.Add(type);

        return state;
    }

    private static Mock<IPlaybackSession> Session(
        string userId = UserId,
        Guid? sessionId = null,
        Guid? deviceId = null,
        bool playing = false,
        TimeSpan currentTime = default)
    {
        var session = new Mock<IPlaybackSession>();
        session.SetupGet(s => s.UserId).Returns(userId);
        session.SetupGet(s => s.SessionId).Returns(sessionId ?? SessionId);
        session.SetupGet(s => s.DeviceId).Returns(deviceId);
        session.SetupGet(s => s.Playing).Returns(playing);
        session.SetupGet(s => s.CurrentTime).Returns(currentTime);

        return session;
    }
}
