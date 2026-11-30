import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {BehaviorSubject, Subject} from 'rxjs';
import {UpdateDevicePlaybackCapabilitiesCommand} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {FakeAudioElement} from '../../testing/fake-audio-element';
import {ApiResult, DeviceApiService} from '../api.service';
import {AuthenticationService} from '../auth/authentication.service';
import {CurrentPlaybackSessionRepositoryService} from '../repositories/current-playback-session-repository.service';
import {FileExplorerNodeRepositoryService} from '../repositories/file-explorer-node-repository.service';
import {PlaybackSession} from '../repositories/models/playback-session';
import {Queue} from '../repositories/models/queue';
import {QueueRepositoryService} from '../repositories/queue-repository.service';
import {ToastService} from '../toasts/toast-service';
import {AudioElementRepositoryService} from './audio-element-repository.service';
import {AudioPlayerCapabilitiesService} from './audio-player-capabilities.service';

describe('AudioPlayerCapabilitiesService', () => {
  let audio: FakeAudioElement;
  let auth: {connected: boolean; connected$: Subject<boolean>; deviceId: string | null};
  let devicesClient: {request: Mock};
  let deviceClient: {updateDeviceCapabilities: Mock};
  let currentSession$: Subject<PlaybackSession | null>;
  let queue$: Subject<Queue>;
  let service: AudioPlayerCapabilitiesService;

  const sentCapabilities = () =>
    devicesClient.request.mock.calls.map(([, call]) => {
      call(deviceClient);
      const command = deviceClient.updateDeviceCapabilities.mock.lastCall![0] as UpdateDevicePlaybackCapabilitiesCommand;
      return command.capabilities;
    });
  const queueOf = (...mimeTypes: string[]) =>
    new Queue(
      null,
      null,
      null,
      mimeTypes.map(mimeType => ({file: {metadata: {mimeType}}}) as unknown as Queue['items'][number])
    );

  beforeEach(() => {
    audio = new FakeAudioElement();
    audio.canPlayType.mockImplementation(mimeType => (mimeType === 'audio/mpeg' ? 'probably' : ''));
    auth = {connected: true, connected$: new Subject(), deviceId: 'device-1'};
    devicesClient = {request: vi.fn().mockResolvedValue(new ApiResult())};
    deviceClient = {updateDeviceCapabilities: vi.fn()};
    currentSession$ = new Subject();
    queue$ = new Subject();

    service = new AudioPlayerCapabilitiesService(
      auth as unknown as AuthenticationService,
      {audio: audio.asAudio()} as AudioElementRepositoryService,
      devicesClient as unknown as DeviceApiService,
      {currentFolder$: new BehaviorSubject(null)} as unknown as FileExplorerNodeRepositoryService,
      {currentSession$} as unknown as CurrentPlaybackSessionRepositoryService,
      {} as ToastService,
      {queue$: () => queue$} as unknown as QueueRepositoryService
    );
    service.initialize();
  });

  it('queue_MimeTypes_ReportsWhatTheAudioElementCanPlay', () => {
    // Act
    queue$.next(queueOf('audio/mpeg', 'audio/flac', 'audio/mpeg'));

    // Assert
    expect(audio.canPlayType).toHaveBeenCalledTimes(2);
    expect(sentCapabilities()).toEqual([{'audio/mpeg': true, 'audio/flac': false}]);
  });

  it('capabilities_Unchanged_AreNotResent', () => {
    // Act
    queue$.next(queueOf('audio/mpeg'));
    queue$.next(queueOf('audio/mpeg'));
    currentSession$.next({currentNode: {metadata: {isMedia: true, mimeType: 'audio/mpeg'}}} as PlaybackSession);

    // Assert
    expect(devicesClient.request).toHaveBeenCalledTimes(1);
  });

  it('login_NewDevice_ResendsUnchangedCapabilities', () => {
    // Arrange
    queue$.next(queueOf('audio/mpeg'));

    // Act: signed out and in again in the same page as a new device (cleared storage)
    auth.deviceId = 'device-2';
    auth.connected$.next(true);

    // Assert
    expect(sentCapabilities()).toEqual([{'audio/mpeg': true}, {'audio/mpeg': true}]);
  });

  it('login_SameDevice_DoesNotResendUnchangedCapabilities', () => {
    // Arrange
    queue$.next(queueOf('audio/mpeg'));

    // Act
    auth.connected$.next(true);

    // Assert
    expect(devicesClient.request).toHaveBeenCalledTimes(1);
  });

  it('capabilities_NewMimeType_SendsMergedCapabilities', () => {
    // Arrange
    queue$.next(queueOf('audio/mpeg'));

    // Act
    currentSession$.next({currentNode: {metadata: {isMedia: true, mimeType: 'audio/flac'}}} as PlaybackSession);

    // Assert
    expect(sentCapabilities()[1]).toEqual({'audio/mpeg': true, 'audio/flac': false});
  });

  it('capabilities_Disconnected_AreSentOnceConnected', () => {
    // Arrange
    auth.connected = false;
    queue$.next(queueOf('audio/mpeg'));
    const sentWhileDisconnected = devicesClient.request.mock.calls.length;

    // Act
    auth.connected = true;
    auth.connected$.next(true);

    // Assert
    expect(sentWhileDisconnected).toBe(0);
    expect(sentCapabilities()).toEqual([{'audio/mpeg': true}]);
  });

  it('currentFolder_Files_ReportsTheirMimeTypes', () => {
    // Arrange
    const folder$ = new BehaviorSubject<unknown>(null);
    const otherService = new AudioPlayerCapabilitiesService(
      auth as unknown as AuthenticationService,
      {audio: audio.asAudio()} as AudioElementRepositoryService,
      devicesClient as unknown as DeviceApiService,
      {currentFolder$: folder$} as unknown as FileExplorerNodeRepositoryService,
      {currentSession$: new Subject()} as unknown as CurrentPlaybackSessionRepositoryService,
      {} as ToastService,
      {queue$: () => new Subject()} as unknown as QueueRepositoryService
    );
    otherService.initialize();
    const file = Object.assign(Object.create(FileExplorerFileNode.prototype), {metadata: {mimeType: 'audio/mpeg'}});

    // Act
    folder$.next({children: [file, {metadata: {mimeType: 'ignored/folder'}}]});

    // Assert
    expect(sentCapabilities()).toEqual([{'audio/mpeg': true}]);
  });
});
