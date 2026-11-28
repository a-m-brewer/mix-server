import { beforeEach, describe, expect, it, type MockedObject, vi } from "vitest";
import { HubConnectionState } from "@microsoft/signalr";
import { PlaybackGrantedDto, PlaybackSessionDto } from "../../generated-clients/mix-server-clients";
import { FakeHubConnection } from "../../testing/fake-hub-connection";
import { PlaybackSessionConverterService } from "../converters/playback-session-converter.service";
import { PlaybackGranted } from "../repositories/models/playback-granted";
import { PlaybackSession } from "../repositories/models/playback-session";
import { PlaybackState } from "../repositories/models/playback-state";
import { SessionSignalrClientService } from "./session-signalr-client.service";

describe('SessionSignalrClientService', () => {
  let converter: MockedObject<PlaybackSessionConverterService>;
  let connection: FakeHubConnection;
  let service: SessionSignalrClientService;

  beforeEach(() => {
    converter = {
      fromDto: vi.fn(),
      fromPlaybackGrantedDto: vi.fn()
    } as unknown as MockedObject<PlaybackSessionConverterService>;
    connection = new FakeHubConnection();
    service = new SessionSignalrClientService(converter);
    service.registerMethods(connection.asHubConnection());
  });

  it('currentSessionUpdated_WithSession_EmitsConvertedSession', () => {
    // Arrange
    const session = { id: 'session-1' } as PlaybackSession;
    converter.fromDto.mockReturnValue(session);
    const emitted: Array<PlaybackSession | null> = [];
    service.currentPlaybackSessionUpdated$().subscribe(s => emitted.push(s));

    // Act
    connection.emit('CurrentSessionUpdated', { currentPlaybackSession: { id: 'session-1', currentTime: 12 } });

    // Assert
    expect(emitted).toEqual([session]);
    const dto = converter.fromDto.mock.calls[0][0];
    expect(dto).toBeInstanceOf(PlaybackSessionDto);
    expect(dto.id).toBe('session-1');
    expect(dto.currentTime).toBe(12);
  });

  it('currentSessionUpdated_WithoutSession_EmitsNull', () => {
    // Arrange
    const emitted: Array<PlaybackSession | null> = [];
    service.currentPlaybackSessionUpdated$().subscribe(s => emitted.push(s));

    // Act
    connection.emit('CurrentSessionUpdated', {});

    // Assert
    expect(emitted).toEqual([null]);
    expect(converter.fromDto).not.toHaveBeenCalled();
  });

  it('playbackStateUpdated_EmitsPlaybackState', () => {
    // Arrange
    const emitted: PlaybackState[] = [];
    service.playbackState$.subscribe(s => emitted.push(s));

    // Act
    connection.emit('PlaybackStateUpdated', { currentTime: 42.5, deviceId: 'device-2', playing: true });

    // Assert
    expect(emitted).toEqual([new PlaybackState(42.5, 'device-2', true)]);
  });

  it('pauseRequested_EmitsTrue', () => {
    // Arrange
    const emitted: boolean[] = [];
    service.pauseRequested$.subscribe(s => emitted.push(s));

    // Act
    connection.emit('PauseRequested');

    // Assert
    expect(emitted).toEqual([true]);
  });

  it('playbackGranted_EmitsConvertedGrant', () => {
    // Arrange
    const granted = new PlaybackGranted(10, 'device-1', true, false);
    converter.fromPlaybackGrantedDto.mockReturnValue(granted);
    const emitted: PlaybackGranted[] = [];
    service.playbackGranted$.subscribe(s => emitted.push(s));

    // Act
    connection.emit('PlaybackGranted', { currentTime: 10, deviceId: 'device-1', playing: true, useDeviceCurrentTime: false });

    // Assert
    expect(emitted).toEqual([granted]);
    const dto = converter.fromPlaybackGrantedDto.mock.calls[0][0];
    expect(dto).toBeInstanceOf(PlaybackGrantedDto);
    expect(dto.useDeviceCurrentTime).toBe(false);
  });

  it('updatePlaybackState_Connected_SendsCurrentTime', () => {
    // Arrange
    connection.state = HubConnectionState.Connected;

    // Act
    service.updatePlaybackState(61.25);

    // Assert
    expect(connection.send).toHaveBeenCalledWith('UpdatePlaybackState', { currentTime: 61.25 });
  });

  it.each([HubConnectionState.Disconnected, HubConnectionState.Reconnecting, HubConnectionState.Connecting])(
    'updatePlaybackState_%s_SendsNothing', state => {
      // Arrange
      connection.state = state;

      // Act
      service.updatePlaybackState(61.25);

      // Assert
      expect(connection.send).not.toHaveBeenCalled();
    });
});
