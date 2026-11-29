import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {HubConnectionState} from '@microsoft/signalr';
import {BehaviorSubject, firstValueFrom, NEVER, Observable, of, Subject, throwError} from 'rxjs';
import {
  PlaybackGrantedDto,
  PlaybackSessionDto,
  RequestPlaybackCommand,
  SeekRequest,
  SessionClient,
  SetPlayingCommand,
  SyncPlaybackSessionCommand,
  SyncPlaybackSessionResponse
} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {FakeAudioElement} from '../../testing/fake-audio-element';
import {FakeHubConnection} from '../../testing/fake-hub-connection';
import {SessionApiService} from '../api.service';
import {AudioElementRepositoryService} from '../audio-player/audio-element-repository.service';
import {AuthenticationService} from '../auth/authentication.service';
import {ServerConnectionState} from '../auth/enums/ServerConnectionState';
import {FileExplorerNodeConverterService} from '../converters/file-explorer-node-converter.service';
import {PlaybackSessionConverterService} from '../converters/playback-session-converter.service';
import {TracklistConverterService} from '../converters/tracklist-converter.service';
import {NodeCacheService} from '../nodes/node-cache.service';
import {SessionSignalrClientService} from '../signalr/session-signalr-client.service';
import {ToastService} from '../toasts/toast-service';
import {CurrentPlaybackSessionRepositoryService} from './current-playback-session-repository.service';
import {LoadingRepositoryService} from './loading-repository.service';
import {PlaybackGrantedEvent} from './models/playback-granted-event';
import {PlaybackSession} from './models/playback-session';
import {PlaybackState} from './models/playback-state';

// The repository runs against the real SessionApiService, SessionSignalrClientService and
// PlaybackSessionConverterService; only the generated SessionClient (HTTP), the hub connection,
// the node cache and the toast/auth services are faked.
describe('CurrentPlaybackSessionRepositoryService', () => {
  const thisDevice = 'device-this';
  const otherDevice = 'device-other';

  let status$: BehaviorSubject<ServerConnectionState>;
  let sessionClient: Record<'syncPlaybackSession' | 'requestPlayback' | 'requestPause' | 'setPlaying' | 'seek', Mock>;
  let toast: {logServerError: Mock};
  let loading: LoadingRepositoryService;
  let audio: FakeAudioElement;
  let hub: FakeHubConnection;
  let tracklistConverter: {createTracklistForm: Mock};
  let service: CurrentPlaybackSessionRepositoryService;

  const sessionJson = (id: string, overrides: Partial<{currentTime: number; deviceId: string; playing: boolean}> = {}) => ({
    id,
    fileDirectory: 'root/folder',
    file: {name: `${id}.mp3`},
    streamKey: {key: `key-${id}`, expires: 1},
    lastPlayed: new Date(0).toISOString(),
    playing: false,
    currentTime: 0,
    deviceId: thisDevice,
    autoPlay: false,
    ...overrides
  });
  const syncResponse = (useClientState: boolean, session?: ReturnType<typeof sessionJson>) =>
    new SyncPlaybackSessionResponse({
      useClientState,
      session: session ? PlaybackSessionDto.fromJS(session) : undefined
    });
  const notFound = () => throwError(() => ({status: 404}));
  const flushPromises = async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  };
  const loadSession = async (json = sessionJson('session-1')) => {
    hub.emit('CurrentSessionUpdated', {currentPlaybackSession: json});
    return service.currentSession!;
  };

  beforeEach(() => {
    status$ = new BehaviorSubject<ServerConnectionState>(ServerConnectionState.Disconnected);
    sessionClient = {
      syncPlaybackSession: vi.fn((): Observable<unknown> => of(syncResponse(true))),
      requestPlayback: vi.fn(),
      requestPause: vi.fn(() => of(undefined)),
      setPlaying: vi.fn(() => of(undefined)),
      seek: vi.fn(() => of(undefined))
    };
    toast = {logServerError: vi.fn()};
    loading = new LoadingRepositoryService();
    audio = new FakeAudioElement();
    hub = new FakeHubConnection();
    tracklistConverter = {createTracklistForm: vi.fn()};

    const nodeConverter = {
      fromFileExplorerFileNode: vi.fn(file => ({name: file.name, metadata: {isMedia: true}}) as unknown as FileExplorerFileNode)
    };
    const nodeCache = {
      getFileByNode$: vi.fn((node: FileExplorerFileNode) => new BehaviorSubject(node).asObservable())
    };
    const converter = new PlaybackSessionConverterService(
      nodeConverter as unknown as FileExplorerNodeConverterService,
      nodeCache as unknown as NodeCacheService
    );
    const signalR = new SessionSignalrClientService(converter);
    signalR.registerMethods(hub.asHubConnection());

    service = new CurrentPlaybackSessionRepositoryService(
      {audio: audio.asAudio()} as unknown as AudioElementRepositoryService,
      converter,
      loading,
      new SessionApiService(sessionClient as unknown as SessionClient, toast as unknown as ToastService, loading),
      signalR,
      tracklistConverter as unknown as TracklistConverterService,
      {serverConnectionStatus$: status$, deviceId: thisDevice} as unknown as AuthenticationService
    );
  });

  describe('sync on connect', () => {
    it('connected_SyncInFlight_LeavesGlobalLoadingStateFalse', async () => {
      // Arrange
      // Fired on every login: rows and player controls ignore input while the app-wide loading state is set
      sessionClient.syncPlaybackSession.mockReturnValue(NEVER);

      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      expect(sessionClient.syncPlaybackSession).toHaveBeenCalledTimes(1);
      expect(loading.status.loading).toBe(false);
    });

    it('connected_SessionChangedWhileSyncInFlight_KeepsTheNewerSession', async () => {
      // Arrange
      // The sync no longer blocks clicks, so a file can be played (or another device's session arrive) before it answers
      const response$ = new Subject<SyncPlaybackSessionResponse>();
      sessionClient.syncPlaybackSession.mockReturnValue(response$);
      status$.next(ServerConnectionState.Connected);
      await flushPromises();
      const newer = await loadSession(sessionJson('newer'));

      // Act
      response$.next(syncResponse(false, sessionJson('stale')));
      await flushPromises();

      // Assert
      expect(service.currentSession).toBe(newer);
    });

    it('connected_SessionChangedWhileSyncInFlight_404KeepsTheNewerSession', async () => {
      // Arrange
      const response$ = new Subject<SyncPlaybackSessionResponse>();
      sessionClient.syncPlaybackSession.mockReturnValue(response$);
      status$.next(ServerConnectionState.Connected);
      await flushPromises();
      const newer = await loadSession(sessionJson('newer'));

      // Act
      response$.error({status: 404});
      await flushPromises();

      // Assert
      expect(service.currentSession).toBe(newer);
    });

    it('requestPlayback_UserAction_SetsGlobalLoadingStateWhileInFlight', async () => {
      // Arrange
      sessionClient.requestPlayback.mockReturnValue(NEVER);

      // Act
      void service.requestPlayback(thisDevice);
      await flushPromises();

      // Assert
      expect(loading.status.isLoadingAction('RequestPlayback')).toBe(true);
    });

    it('connected_WithoutLocalSession_SendsAudioStateAndLoadsServerSession', async () => {
      // Arrange
      audio.duration = 120;
      audio.paused = false;
      audio.currentTime = 33;
      sessionClient.syncPlaybackSession.mockReturnValue(of(syncResponse(false, sessionJson('server-session', {currentTime: 40}))));

      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      const command = sessionClient.syncPlaybackSession.mock.calls[0][0] as SyncPlaybackSessionCommand;
      expect(command.playbackSessionId).toBeUndefined();
      expect(command.playing).toBe(true);
      expect(command.currentTime).toBe(33);
      expect(service.currentSession?.id).toBe('server-session');
      expect(service.currentSession?.state).toEqual(new PlaybackState(40, thisDevice, false));
    });

    it('connected_AudioWithoutDuration_ReportsNotPlaying', async () => {
      // Arrange
      audio.duration = NaN;
      audio.paused = false;

      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      const command = sessionClient.syncPlaybackSession.mock.calls[0][0] as SyncPlaybackSessionCommand;
      expect(command.playing).toBe(false);
    });

    it('connected_UseClientState_KeepsLocalSession', async () => {
      // Arrange
      const local = await loadSession(sessionJson('local', {currentTime: 10}));
      sessionClient.syncPlaybackSession.mockReturnValue(of(syncResponse(true, sessionJson('local', {currentTime: 99}))));

      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      const command = sessionClient.syncPlaybackSession.mock.calls[0][0] as SyncPlaybackSessionCommand;
      expect(command.playbackSessionId).toBe('local');
      expect(service.currentSession).toBe(local);
      expect(service.currentSession?.state.currentTime).toBe(10);
    });

    it('connected_ServerClearedSession_ClearsLocalSession', async () => {
      // Arrange
      await loadSession();
      sessionClient.syncPlaybackSession.mockReturnValue(of(syncResponse(false)));

      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      expect(service.currentSession).toBeNull();
    });

    it('connected_ServerHasNoSession404_ClearsStaleLocalSessionWithoutToast', async () => {
      // Arrange: the session was cleared on another device while this one was offline.
      await loadSession();
      sessionClient.syncPlaybackSession.mockReturnValue(notFound());

      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      expect(service.currentSession).toBeNull();
      expect(toast.logServerError).not.toHaveBeenCalled();
    });

    it('connected_ServerError_KeepsLocalSessionAndShowsToast', async () => {
      // Arrange
      const local = await loadSession();
      sessionClient.syncPlaybackSession.mockReturnValue(throwError(() => ({status: 500})));

      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      expect(service.currentSession).toBe(local);
      expect(toast.logServerError).toHaveBeenCalledWith({status: 500}, 'Failed to sync playback session');
    });

    it('disconnected_DoesNotSync', async () => {
      // Act
      status$.next(ServerConnectionState.Disconnected);
      await flushPromises();

      // Assert
      expect(sessionClient.syncPlaybackSession).not.toHaveBeenCalled();
    });

    it('unauthorized_ClearsSessionAndDestroysIt', async () => {
      // Arrange
      const session = await loadSession();
      const destroy = vi.spyOn(session, 'destroy');

      // Act
      status$.next(ServerConnectionState.Unauthorized);

      // Assert
      expect(service.currentSession).toBeNull();
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(sessionClient.syncPlaybackSession).not.toHaveBeenCalled();
    });
  });

  describe('SignalR events', () => {
    it('currentSessionUpdated_ReplacesSessionAndDestroysPrevious', async () => {
      // Arrange
      const first = await loadSession(sessionJson('first'));
      const destroy = vi.spyOn(first, 'destroy');
      const emitted: Array<string | undefined> = [];
      service.currentSession$.subscribe(s => emitted.push(s?.id));

      // Act
      await loadSession(sessionJson('second'));

      // Assert
      expect(service.currentSession?.id).toBe('second');
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(emitted).toEqual(['first', 'second']);
    });

    it('currentSessionUpdated_WithoutSession_ClearsSession', async () => {
      // Arrange
      await loadSession();

      // Act
      hub.emit('CurrentSessionUpdated', {});

      // Assert
      expect(service.currentSession).toBeNull();
    });

    it('playbackStateUpdated_UpdatesStateKeepingSessionIdentity', async () => {
      // Arrange
      await loadSession();
      const sessionIds: Array<string | undefined> = [];
      service.currentSession$.subscribe(s => sessionIds.push(s?.id));
      const playing: boolean[] = [];
      service.currentSessionPlaying$.subscribe(p => playing.push(p));
      const devices: Array<string | null | undefined> = [];
      service.currentPlaybackDevice$.subscribe(d => devices.push(d));

      // Act
      hub.emit('PlaybackStateUpdated', {currentTime: 12, deviceId: otherDevice, playing: true});

      // Assert
      expect(service.currentSession?.state).toEqual(new PlaybackState(12, otherDevice, true));
      expect(service.currentPlaybackDevice).toBe(otherDevice);
      expect(sessionIds).toEqual(['session-1']);
      expect(playing).toEqual([false, true]);
      expect(devices).toEqual([thisDevice, otherDevice]);
    });

    it('playbackStateUpdated_WithoutSession_IsIgnored', async () => {
      // Arrange
      const states: PlaybackState[] = [];
      service.currentState$.subscribe(s => states.push(s));

      // Act
      hub.emit('PlaybackStateUpdated', {currentTime: 12, deviceId: otherDevice, playing: true});

      // Assert
      expect(service.currentSession).toBeNull();
      expect(states).toEqual([]);
    });

    it('pauseRequested_IsForwarded', () => {
      // Arrange
      const emitted: boolean[] = [];
      service.pauseRequested$.subscribe(p => emitted.push(p));

      // Act
      hub.emit('PauseRequested');

      // Assert
      expect(emitted).toEqual([true]);
    });

    it('playbackGranted_ToThisDevice_UpdatesStateAndEmitsGrantedEvent', async () => {
      // Arrange
      await loadSession(sessionJson('session-1', {deviceId: otherDevice}));
      const granted: PlaybackGrantedEvent[] = [];
      service.playbackGranted$.subscribe(g => granted.push(g));

      // Act
      hub.emit('PlaybackGranted', {currentTime: 50, deviceId: thisDevice, playing: true, useDeviceCurrentTime: true});

      // Assert
      expect(service.currentPlaybackDevice).toBe(thisDevice);
      expect(service.currentSession?.state.currentTime).toBe(50);
      expect(granted).toEqual([{useDeviceCurrentTime: true, granted: true, currentTime: 50}]);
    });

    it('playbackGranted_ToOtherDevice_HandsOverWithoutGrantedEventAndStopsLoading', async () => {
      // Arrange
      await loadSession();
      loading.startLoadingAction('RequestPlayback');
      const granted: PlaybackGrantedEvent[] = [];
      service.playbackGranted$.subscribe(g => granted.push(g));

      // Act
      hub.emit('PlaybackGranted', {currentTime: 7, deviceId: otherDevice, playing: true, useDeviceCurrentTime: false});

      // Assert
      expect(service.currentPlaybackDevice).toBe(otherDevice);
      expect(granted).toEqual([]);
      expect(loading.status.isLoadingAction('RequestPlayback')).toBe(false);
    });
  });

  describe('commands', () => {
    it('requestPlayback_NullDevice_SendsUndefinedAndAppliesGrant', async () => {
      // Arrange
      await loadSession(sessionJson('session-1', {deviceId: otherDevice}));
      sessionClient.requestPlayback.mockReturnValue(
        of(
          PlaybackGrantedDto.fromJS({
            currentTime: 3,
            deviceId: thisDevice,
            playing: true,
            useDeviceCurrentTime: false
          })
        )
      );
      const granted: PlaybackGrantedEvent[] = [];
      service.playbackGranted$.subscribe(g => granted.push(g));

      // Act
      await service.requestPlayback(null);

      // Assert
      const command = sessionClient.requestPlayback.mock.calls[0][0] as RequestPlaybackCommand;
      expect(command.deviceId).toBeUndefined();
      expect(service.currentPlaybackDevice).toBe(thisDevice);
      expect(granted).toEqual([{useDeviceCurrentTime: false, granted: true, currentTime: 3}]);
      expect(loading.status.isLoadingAction('RequestPlayback')).toBe(false);
    });

    it('requestPlaybackOnCurrentPlaybackDevice_SendsSessionDevice', async () => {
      // Arrange
      await loadSession(sessionJson('session-1', {deviceId: otherDevice}));
      sessionClient.requestPlayback.mockReturnValue(
        of(
          PlaybackGrantedDto.fromJS({
            currentTime: 3,
            deviceId: otherDevice,
            playing: true,
            useDeviceCurrentTime: false
          })
        )
      );

      // Act
      await service.requestPlaybackOnCurrentPlaybackDevice();

      // Assert
      const command = sessionClient.requestPlayback.mock.calls[0][0] as RequestPlaybackCommand;
      expect(command.deviceId).toBe(otherDevice);
    });

    it('requestPlayback_Fails_KeepsStateAndShowsToast', async () => {
      // Arrange
      await loadSession();
      sessionClient.requestPlayback.mockReturnValue(throwError(() => ({status: 500})));

      // Act
      await service.requestPlayback(otherDevice);

      // Assert
      expect(service.currentPlaybackDevice).toBe(thisDevice);
      expect(toast.logServerError).toHaveBeenCalledWith({status: 500}, 'Failed to request playback');
      expect(loading.status.isLoadingAction('RequestPlayback')).toBe(false);
    });

    it('setDevicePlaying_SendsPlayingAndTime', async () => {
      // Act
      service.setDevicePlaying(21, true);
      await flushPromises();

      // Assert
      const command = sessionClient.setPlaying.mock.calls[0][0] as SetPlayingCommand;
      expect(command.playing).toBe(true);
      expect(command.currentTime).toBe(21);
    });

    it('seek_SendsTime', async () => {
      // Act
      service.seek(90);
      await flushPromises();

      // Assert
      expect((sessionClient.seek.mock.calls[0][0] as SeekRequest).time).toBe(90);
    });

    it('requestPause_CallsServer', async () => {
      // Act
      service.requestPause();
      await flushPromises();

      // Assert
      expect(sessionClient.requestPause).toHaveBeenCalledTimes(1);
    });

    it('updatePlaybackState_SendsOverSignalROnlyWithSession', async () => {
      // Arrange
      hub.state = HubConnectionState.Connected;

      // Act
      service.updatePlaybackState(5);
      await loadSession();
      service.updatePlaybackState(6);

      // Assert
      expect(hub.send.mock.calls).toEqual([['UpdatePlaybackState', {currentTime: 6}]]);
    });
  });

  describe('local state', () => {
    it('setDevicePlayingState_UpdatesOnlyPlaying', async () => {
      // Arrange
      await loadSession(sessionJson('session-1', {currentTime: 15}));

      // Act
      service.setDevicePlayingState(true);

      // Assert
      expect(service.currentSession?.state).toEqual(new PlaybackState(15, thisDevice, true));
      expect(await firstValueFrom(service.currentSessionPlaying$)).toBe(true);
    });

    it('setDevicePlayingStateCurrentTime_UpdatesOnlyTime', async () => {
      // Arrange
      await loadSession(sessionJson('session-1', {currentTime: 15, playing: true}));

      // Act
      service.setDevicePlayingStateCurrentTime(80);

      // Assert
      expect(service.currentSession?.state).toEqual(new PlaybackState(80, thisDevice, true));
    });

    it('setDevicePlayingState_WithoutSession_DoesNothing', () => {
      // Act
      service.setDevicePlayingState(true);
      service.setDevicePlayingStateCurrentTime(80);

      // Assert
      expect(service.currentSession).toBeNull();
    });

    it('updateCurrentSessionTracklist_SetsFormOnMediaInfoAndNotifies', async () => {
      // Arrange
      const session = await loadSession();
      (session.currentNode.metadata as unknown as {mediaInfo: object}).mediaInfo = {};
      const form = {markAsDirty: vi.fn(), controls: {}};
      tracklistConverter.createTracklistForm.mockReturnValue(form);
      const changes: Array<PlaybackSession | null> = [];
      service.currentSessionTracklistChanged$.subscribe(s => changes.push(s));
      changes.length = 0;

      // Act
      service.updateCurrentSessionTracklist({} as never, false);

      // Assert
      expect(service.currentSession?.currentNode.metadata.mediaInfo?.tracklist).toBe(form);
      expect(form.markAsDirty).not.toHaveBeenCalled();
      expect(changes.at(-1)).toBe(service.currentSession);
      expect(changes.length).toBeGreaterThan(0);
    });
  });
});
