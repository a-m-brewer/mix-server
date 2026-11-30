import {beforeEach, describe, expect, it} from 'vitest';
import {BehaviorSubject, firstValueFrom} from 'rxjs';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {AuthenticationService} from '../auth/authentication.service';
import {CurrentPlaybackSessionRepositoryService} from '../repositories/current-playback-session-repository.service';
import {DeviceRepositoryService} from '../repositories/device-repository.service';
import {Device} from '../repositories/models/device';
import {PlaybackSession} from '../repositories/models/playback-session';
import {PlaybackDeviceRepositoryService} from '../repositories/playback-device-repository.service';
import {UnreliablePlaybackRepositoryService} from '../repositories/unreliable-playback-repository.service';
import {PlaybackDeviceService} from './playback-device.service';

describe('PlaybackDeviceService', () => {
  const device = (id: string, canPlay = true) =>
    new Device(
      id,
      undefined!,
      undefined!,
      new Date(),
      true,
      id === 'this',
      true,
      canPlay ? {'audio/mpeg': true} : {},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
  const session = {
    currentNode: {hasCompletedTranscode: false, metadata: {mimeType: 'audio/mpeg'}, path: {key: 'mix.mp3'}} as FileExplorerFileNode
  } as PlaybackSession;

  let devices$: BehaviorSubject<Device[]>;
  let currentDevice$: BehaviorSubject<Device | null>;
  let currentPlaybackDevice$: BehaviorSubject<string | null>;
  let service: PlaybackDeviceService;

  beforeEach(() => {
    devices$ = new BehaviorSubject([device('this'), device('phone'), device('old-tv', false)]);
    currentDevice$ = new BehaviorSubject<Device | null>(devices$.value[0]);
    currentPlaybackDevice$ = new BehaviorSubject<string | null>(null);

    service = new PlaybackDeviceService(
      {deviceId: 'this'} as AuthenticationService,
      {devices$, onlineDevices$: devices$, currentDevice$} as unknown as DeviceRepositoryService,
      new PlaybackDeviceRepositoryService(new UnreliablePlaybackRepositoryService()),
      {currentPlaybackDevice$, currentSession$: new BehaviorSubject(session)} as unknown as CurrentPlaybackSessionRepositoryService
    );
  });

  it('requestPlaybackDevice_NoPlaybackDevice_IsCurrentDevice', () => {
    // Assert
    expect(service.requestPlaybackDevice?.id).toBe('this');
  });

  it('requestPlaybackDevice_SessionOnOtherDevice_IsThatDevice', () => {
    // Act
    currentPlaybackDevice$.next('phone');

    // Assert
    expect(service.requestPlaybackDevice?.id).toBe('phone');
  });

  it('otherValidPlaybackDevices_NoPlaybackDevice_ExcludesThisDeviceAndIncapableDevices', async () => {
    // Act
    const others = await firstValueFrom(service.otherValidPlaybackDevices$);

    // Assert
    expect(others.map(d => d.id)).toEqual(['phone']);
  });

  it('otherValidPlaybackDevices_PlayingOnPhone_ExcludesPhone', async () => {
    // Arrange
    currentPlaybackDevice$.next('phone');

    // Act
    const others = await firstValueFrom(service.otherValidPlaybackDevices$);

    // Assert
    expect(others.map(d => d.id)).toEqual(['this']);
  });
});
