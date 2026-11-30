import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {BehaviorSubject, firstValueFrom, of, Subject} from 'rxjs';
import {FakeAudioElement} from '../../testing/fake-audio-element';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {AuthenticationService} from '../auth/authentication.service';
import {StreamUrlService} from '../converters/stream-url.service';
import {CurrentPlaybackSessionRepositoryService} from '../repositories/current-playback-session-repository.service';
import {DeviceRepositoryService} from '../repositories/device-repository.service';
import {LoadingRepositoryService} from '../repositories/loading-repository.service';
import {PlaybackGrantedEvent} from '../repositories/models/playback-granted-event';
import {PlaybackSession} from '../repositories/models/playback-session';
import {PlaybackState} from '../repositories/models/playback-state';
import {QueueItem} from '../repositories/models/queue-item';
import {QueueRepositoryService} from '../repositories/queue-repository.service';
import {UnreliablePlaybackRepositoryService} from '../repositories/unreliable-playback-repository.service';
import {SessionService} from '../sessions/session.service';
import {ToastService} from '../toasts/toast-service';
import {AudioElementRepositoryService} from './audio-element-repository.service';
import {AudioPlayerStateService} from './audio-player-state.service';
import {AudioPlayerService} from './audio-player.service';
import {AudioSessionService} from './audio-session.service';
import {PlaybackDeviceService} from './playback-device.service';
import {PlaybackDiagnosticsService} from './playback-diagnostics.service';

const thisDevice = 'this-device';
const otherDevice = 'other-device';

// Promise chains (mutex, play().then()) settle within a few microtasks.
const flushPromises = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
};

function createNode(overrides: Partial<FileExplorerFileNode> = {}): FileExplorerFileNode {
  const node = {
    path: {fileName: 'mix.mp3', key: 'root/mix.mp3'},
    metadata: {isMedia: true, mimeType: 'audio/mpeg', mediaInfo: null},
    hasCompletedTranscode: false,
    clientPlaybackSupported: true,
    ...overrides
  } as unknown as FileExplorerFileNode;
  node.isEqual = (other => other === node) as FileExplorerFileNode['isEqual'];
  return node;
}

function createSession(deviceId: string, currentTime = 30, node = createNode()): PlaybackSession {
  return {
    id: 'session-1',
    currentNode: node,
    deviceId,
    state: new PlaybackState(currentTime, deviceId, false),
    streamKey: {key: 'stream-key', expires: 1234}
  } as unknown as PlaybackSession;
}

describe('AudioPlayerService', () => {
  let audio: FakeAudioElement;
  let audioElementRepository: {audio: HTMLAudioElement; playFromTime: Mock; attachHls: Mock};
  let audioSession: Record<string, Mock>;
  let audioPlayerState: AudioPlayerStateService;
  let connected$: BehaviorSubject<boolean>;
  let repository: {
    currentSession$: Subject<PlaybackSession | null>;
    currentState$: Subject<PlaybackState>;
    pauseRequested$: Subject<boolean>;
    playbackGranted$: Subject<PlaybackGrantedEvent>;
    currentPlaybackDevice$: BehaviorSubject<string | null>;
    currentSessionPlaying$: BehaviorSubject<boolean>;
    currentPlaybackDevice: string | null;
    currentSession: PlaybackSession | null;
    [method: string]: unknown;
  } & Record<
    'requestPause' | 'seek' | 'setDevicePlaying' | 'setDevicePlayingState' | 'setDevicePlayingStateCurrentTime' | 'updatePlaybackState',
    Mock
  >;
  let nextQueueItem$: BehaviorSubject<QueueItem | null>;
  let previousQueueItem$: BehaviorSubject<QueueItem | null>;
  let sessionService: Record<'skip' | 'back' | 'setSessionEnded' | 'clearSession', Mock>;
  let loading: {stopLoadingAction: Mock; status$: () => unknown};
  let toast: {error: Mock; warning: Mock};
  let diagnostics: {noteAppSeek: Mock; logDurationMismatch: Mock};
  let unreliable: {add: Mock};

  const createService = () =>
    new AudioPlayerService(
      audioElementRepository as unknown as AudioElementRepositoryService,
      audioSession as unknown as AudioSessionService,
      audioPlayerState,
      {deviceId: thisDevice, connected$} as unknown as AuthenticationService,
      {currentDevice$: new BehaviorSubject({id: thisDevice})} as unknown as DeviceRepositoryService,
      loading as unknown as LoadingRepositoryService,
      {
        requestPlaybackDevice$: new BehaviorSubject({id: thisDevice, interactedWith: true, isCurrentDevice: true})
      } as unknown as PlaybackDeviceService,
      diagnostics as unknown as PlaybackDiagnosticsService,
      repository as unknown as CurrentPlaybackSessionRepositoryService,
      {
        queuePosition$: () => new BehaviorSubject(null),
        nextQueueItem$: () => nextQueueItem$,
        previousQueueItem$: () => previousQueueItem$,
        queue$: () => new BehaviorSubject({items: []})
      } as unknown as QueueRepositoryService,
      sessionService as unknown as SessionService,
      {
        getStreamUrl: (id: string, key: string, expires: number) => `stream/${id}?key=${key}&expires=${expires}`
      } as unknown as StreamUrlService,
      toast as unknown as ToastService,
      unreliable as unknown as UnreliablePlaybackRepositoryService
    );

  const setSession = async (session: PlaybackSession | null) => {
    repository.currentSession = session;
    repository.currentPlaybackDevice = session?.state.deviceId ?? null;
    repository.currentPlaybackDevice$.next(session?.state.deviceId ?? null);
    repository.currentSession$.next(session);
    await flushPromises();
  };

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    audio = new FakeAudioElement();
    audioElementRepository = {
      audio: audio.asAudio(),
      attachHls: vi.fn(),
      playFromTime: vi.fn(async (currentTime: number) => {
        audio.currentTime = currentTime;
        audio.duration = 300;
        audio.paused = false;
      })
    };
    audioSession = {};
    for (const method of [
      'createMetadata',
      'updatePositionState',
      'setPlaying',
      'setPaused',
      'withPlayActionHandler',
      'withPauseActionHandler',
      'withNextTrackActionHandler',
      'withPreviousTrackActionHandler',
      'withSeekTo'
    ]) {
      audioSession[method] = vi.fn(() => audioSession);
    }
    audioPlayerState = new AudioPlayerStateService();
    connected$ = new BehaviorSubject(true);
    repository = {
      currentSession$: new Subject(),
      currentState$: new Subject(),
      pauseRequested$: new Subject(),
      playbackGranted$: new Subject(),
      currentPlaybackDevice$: new BehaviorSubject<string | null>(null),
      currentSessionPlaying$: new BehaviorSubject(false),
      currentPlaybackDevice: null,
      currentSession: null,
      requestPause: vi.fn(),
      seek: vi.fn(),
      setDevicePlaying: vi.fn(),
      setDevicePlayingState: vi.fn(),
      setDevicePlayingStateCurrentTime: vi.fn(),
      updatePlaybackState: vi.fn()
    };
    nextQueueItem$ = new BehaviorSubject<QueueItem | null>(null);
    previousQueueItem$ = new BehaviorSubject<QueueItem | null>(null);
    sessionService = {skip: vi.fn(), back: vi.fn(), setSessionEnded: vi.fn(), clearSession: vi.fn()};
    loading = {stopLoadingAction: vi.fn(), status$: () => of({loading: false})};
    toast = {error: vi.fn(), warning: vi.fn()};
    diagnostics = {noteAppSeek: vi.fn(), logDurationMismatch: vi.fn()};
    unreliable = {add: vi.fn().mockReturnValue(true)};
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('currentSession_ThisDevice_PlaysFromSessionTime', async () => {
    // Arrange
    const service = createService();

    // Act
    await setSession(createSession(thisDevice, 30));

    // Assert
    expect(audioElementRepository.playFromTime).toHaveBeenCalledTimes(1);
    expect(audioElementRepository.playFromTime).toHaveBeenCalledWith(30, 'stream/session-1?key=stream-key&expires=1234', false);
    expect(service.playing).toBe(true);
    expect(repository.setDevicePlaying).toHaveBeenCalledWith(30, true);
    expect(repository.setDevicePlayingState).toHaveBeenCalledWith(true);
    expect(audioPlayerState.state.playing).toBe(true);
    expect(audioSession['setPlaying']).toHaveBeenCalled();
    expect(loading.stopLoadingAction).toHaveBeenCalledWith('RequestPlayback');
  });

  it('currentSession_OtherDevice_AttachesStreamWithoutPlaying', async () => {
    // Arrange
    const service = createService();
    const session = createSession(otherDevice, 45);

    // Act
    await setSession(session);

    // Assert
    expect(audioElementRepository.attachHls).toHaveBeenCalledWith('stream/session-1?key=stream-key&expires=1234', false);
    expect(audioElementRepository.playFromTime).not.toHaveBeenCalled();
    expect(await firstValueFrom(service.currentTime$)).toBe(45);
    expect(audioPlayerState.state.node).toBe(session.currentNode);
  });

  it.each([
    ['completed transcode', {hasCompletedTranscode: true, clientPlaybackSupported: true}],
    ['unsupported by client', {hasCompletedTranscode: false, clientPlaybackSupported: false}]
  ])('currentSession_%s_UsesTranscodedStream', async (_, nodeOverrides) => {
    // Arrange
    createService();

    // Act
    await setSession(createSession(thisDevice, 0, createNode(nodeOverrides)));

    // Assert
    expect(audioElementRepository.attachHls).toHaveBeenCalledWith(expect.any(String), true);
    expect(audioElementRepository.playFromTime).toHaveBeenCalledWith(0, expect.any(String), true);
  });

  it('pauseRequested_AnotherDeviceTookOver_PausesLocally', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(thisDevice, 30));
    repository.setDevicePlaying.mockClear();

    // Act
    repository.pauseRequested$.next(true);

    // Assert
    expect(audio.pause).toHaveBeenCalled();
    expect(service.playing).toBe(false);
    expect(audioPlayerState.state.playing).toBe(false);
    expect(audioSession['setPaused']).toHaveBeenCalled();
    expect(repository.setDevicePlaying).toHaveBeenCalledWith(30, false);
    expect(loading.stopLoadingAction).toHaveBeenCalledWith('PauseRequested');
  });

  it('playbackGranted_Granted_SeeksToServerTimeAndPlays', async () => {
    // Arrange
    createService();
    await setSession(createSession(otherDevice, 10));

    // Act
    repository.playbackGranted$.next({granted: true, useDeviceCurrentTime: false, currentTime: 95});
    await flushPromises();

    // Assert
    expect(audioElementRepository.playFromTime).toHaveBeenCalledWith(95, expect.any(String), false);
  });

  it('playbackGranted_UseDeviceCurrentTime_KeepsLocalPosition', async () => {
    // Arrange
    createService();
    await setSession(createSession(otherDevice, 10));

    // Act
    repository.playbackGranted$.next({granted: true, useDeviceCurrentTime: true, currentTime: 95});
    await flushPromises();

    // Assert
    expect(audioElementRepository.playFromTime).toHaveBeenCalledWith(10, expect.any(String), false);
  });

  it('playbackGranted_NotGranted_PausesAtServerTime', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(thisDevice, 10));

    // Act
    repository.playbackGranted$.next({granted: false, useDeviceCurrentTime: true, currentTime: 70});

    // Assert
    expect(audio.pause).toHaveBeenCalled();
    expect(service.currentTime).toBe(70);
    expect(audio.currentTime).toBe(70);
  });

  it('currentTime_Set_NotesTheAppSeekBeforeMovingTheAudio', () => {
    // Arrange
    const service = createService();
    diagnostics.noteAppSeek.mockImplementation(() => expect(audio.currentTime).not.toBe(70));

    // Act
    service.currentTime = 70;

    // Assert
    expect(diagnostics.noteAppSeek).toHaveBeenCalledWith('set-current-time');
    expect(audio.currentTime).toBe(70);
  });

  it('play_Starting_NotesTheAppSeekAroundPlayFromTime', async () => {
    // Arrange
    createService();

    // Act
    await setSession(createSession(thisDevice, 10));

    // Assert
    expect(diagnostics.noteAppSeek.mock.calls.filter(([reason]) => reason === 'play-from-time')).toHaveLength(2);
  });

  describe('duration mismatch', () => {
    const sessionWithServerDuration = (deviceId: string, duration: string | null, node = createNode()) => {
      node.metadata = {isMedia: true, mimeType: 'audio/ogg', mediaInfo: duration ? {duration} : null} as FileExplorerFileNode['metadata'];
      return createSession(deviceId, 30, node);
    };
    const browserReports = async (duration: number) => {
      audio.duration = duration;
      audio.ondurationchange?.();
      await flushPromises();
    };

    it('durationChange_BrowserFarFromServer_ListsFileLogsPausesAndWarns', async () => {
      // Arrange
      const service = createService();
      await setSession(sessionWithServerDuration(thisDevice, '01:08:06'));

      // Act
      await browserReports(3620.7);

      // Assert
      expect(unreliable.add).toHaveBeenCalledWith('root/mix.mp3');
      expect(diagnostics.logDurationMismatch).toHaveBeenCalledWith(3620.7, 4086, 'audio/ogg');
      expect(audio.pause).toHaveBeenCalled();
      expect(repository.setDevicePlaying).toHaveBeenLastCalledWith(30, false);
      expect(service.playing).toBe(false);
      expect(toast.warning).toHaveBeenCalledOnce();
    });

    it.each([
      ['longer than the server', 4086, 4086.4],
      ['a second off', 180, 181],
      ['just under one percent', 3600, 3635],
      ['a short file just under two seconds off', 180, 181.9]
    ])('durationChange_%s_IsLeftAlone', async (_, server, browser) => {
      // Arrange
      createService();
      await setSession(sessionWithServerDuration(thisDevice, new Date(server * 1000).toISOString().substring(11, 19)));

      // Act
      await browserReports(browser);

      // Assert
      expect(unreliable.add).not.toHaveBeenCalled();
      expect(diagnostics.logDurationMismatch).not.toHaveBeenCalled();
    });

    it.each([
      ['just over one percent', 3600, 3640],
      ['a short file over two seconds off', 180, 182.5],
      ['the browser reading it too long', 4086, 4300]
    ])('durationChange_%s_IsFlagged', async (_, server, browser) => {
      // Arrange
      createService();
      await setSession(sessionWithServerDuration(thisDevice, new Date(server * 1000).toISOString().substring(11, 19)));

      // Act
      await browserReports(browser);

      // Assert
      expect(unreliable.add).toHaveBeenCalledOnce();
    });

    it('durationChange_ServerDoesNotKnowTheDuration_IsLeftAlone', async () => {
      // Arrange
      createService();
      await setSession(sessionWithServerDuration(thisDevice, null));

      // Act
      await browserReports(1234);

      // Assert
      expect(unreliable.add).not.toHaveBeenCalled();
    });

    it('durationChange_PlayedFromATranscode_IsLeftAlone', async () => {
      // Arrange
      createService();
      await setSession(sessionWithServerDuration(thisDevice, '01:08:06', createNode({hasCompletedTranscode: true})));

      // Act
      await browserReports(3620.7);

      // Assert
      expect(unreliable.add).not.toHaveBeenCalled();
    });

    it('durationChange_NotPlayingOnThisDevice_ListsFileButDoesNotPauseAnyonesPlayback', async () => {
      // Arrange
      createService();
      await setSession(sessionWithServerDuration(otherDevice, '01:08:06'));

      // Act
      await browserReports(3620.7);

      // Assert
      expect(unreliable.add).toHaveBeenCalledWith('root/mix.mp3');
      expect(diagnostics.logDurationMismatch).toHaveBeenCalledOnce();
      expect(repository.setDevicePlaying).not.toHaveBeenCalled();
      expect(toast.warning).not.toHaveBeenCalled();
    });

    it('durationChange_FileAlreadyListed_DoesNotLogOrPauseAgain', async () => {
      // Arrange
      createService();
      await setSession(sessionWithServerDuration(thisDevice, '01:08:06'));
      unreliable.add.mockReturnValue(false);
      repository.setDevicePlaying.mockClear();

      // Act
      await browserReports(3620.7);

      // Assert
      expect(diagnostics.logDurationMismatch).not.toHaveBeenCalled();
      expect(repository.setDevicePlaying).not.toHaveBeenCalled();
    });
  });

  describe('audio error', () => {
    it('error_WhilePlaying_PausesSoTheUiOffersPlayAndPlayResumes', async () => {
      // Arrange
      const service = createService();
      await setSession(createSession(thisDevice, 30));
      audio.currentTime = 45;
      audio.ontimeupdate?.();

      // Act
      audio.onerror?.();
      await flushPromises();

      // Assert
      expect(service.playing).toBe(false);
      expect(audio.pause).toHaveBeenCalled();
      expect(repository.setDevicePlaying).toHaveBeenLastCalledWith(45, false);
      expect(toast.error).toHaveBeenCalledOnce();

      // Act
      await service.play();

      // Assert
      expect(audioElementRepository.playFromTime).toHaveBeenLastCalledWith(45, expect.any(String), false);
      expect(service.playing).toBe(true);
    });

    it('error_NotPlaying_IsIgnored', async () => {
      // Arrange
      createService();
      await setSession(createSession(otherDevice, 30));

      // Act
      audio.onerror?.();

      // Assert
      expect(audio.pause).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });
  });

  it('play_CalledConcurrently_StartsPlaybackOnce', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(otherDevice, 10));

    // Act
    await Promise.all([service.play(), service.play(), service.play()]);

    // Assert
    expect(audioElementRepository.playFromTime).toHaveBeenCalledTimes(1);
  });

  it('play_NotSupportedError_ClearsSessionAndShowsError', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(otherDevice, 10));
    audioElementRepository.playFromTime.mockRejectedValue(new DOMException('no decoder', 'NotSupportedError'));

    // Act
    await service.play();

    // Assert
    expect(toast.error).toHaveBeenCalledWith('mix.mp3 unsupported', 'Not Supported');
    expect(sessionService.clearSession).toHaveBeenCalledTimes(1);
    expect(loading.stopLoadingAction).toHaveBeenCalledWith('RequestPlayback');
  });

  it('play_OtherPlaybackError_ShowsErrorWithoutClearingSession', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(otherDevice, 10));
    audioElementRepository.playFromTime.mockRejectedValue(new DOMException('user gesture required', 'NotAllowedError'));

    // Act
    await service.play();

    // Assert
    expect(toast.error).toHaveBeenCalledWith('mix.mp3: user gesture required', 'NotAllowedError');
    expect(sessionService.clearSession).not.toHaveBeenCalled();
  });

  it('play_NextAndPreviousQueueItems_RegistersMediaSessionTrackHandlers', async () => {
    // Arrange
    nextQueueItem$.next({file: createNode()} as QueueItem);
    previousQueueItem$.next({file: createNode()} as QueueItem);
    createService();

    // Act
    await setSession(createSession(thisDevice));
    const next = audioSession['withNextTrackActionHandler'].mock.calls[0][0] as () => void;
    const previous = audioSession['withPreviousTrackActionHandler'].mock.calls[0][0] as () => void;
    next();
    previous();

    // Assert
    expect(sessionService.skip).toHaveBeenCalledTimes(1);
    expect(sessionService.back).toHaveBeenCalledTimes(1);
  });

  it('play_NoNextOrPreviousQueueItems_ClearsMediaSessionTrackHandlers', async () => {
    // Arrange
    createService();

    // Act
    await setSession(createSession(thisDevice));

    // Assert
    expect(audioSession['withNextTrackActionHandler']).toHaveBeenCalledWith(null);
    expect(audioSession['withPreviousTrackActionHandler']).toHaveBeenCalledWith(null);
  });

  it('requestPause_CurrentPlaybackDevice_PausesLocally', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(thisDevice, 30));

    // Act
    service.requestPause();
    await flushPromises();

    // Assert
    expect(audio.pause).toHaveBeenCalled();
    expect(repository.setDevicePlaying).toHaveBeenLastCalledWith(30, false);
    expect(repository.requestPause).not.toHaveBeenCalled();
  });

  it('requestPause_OtherPlaybackDevice_AsksServerToPause', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(otherDevice, 30));

    // Act
    service.requestPause();
    await flushPromises();

    // Assert
    expect(repository.requestPause).toHaveBeenCalledTimes(1);
    expect(audio.pause).not.toHaveBeenCalled();
  });

  it.each([
    [500, 200],
    [-5, 0],
    [120, 120]
  ])('seek_%i_SeeksToClampedTime %i', (time, expected) => {
    // Arrange
    const service = createService();
    audio.duration = 200;
    audio.ondurationchange?.();

    // Act
    service.seek(time);

    // Assert
    expect(repository.seek).toHaveBeenCalledWith(expected);
  });

  it('seekOffset_AddsOffsetToCurrentTime', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(otherDevice, 100));
    audio.duration = 300;
    audio.ondurationchange?.();

    // Act
    service.seekOffset(-30);

    // Assert
    expect(repository.seek).toHaveBeenCalledWith(70);
  });

  it('duration$_ServerAndClientDurations_UsesLonger', async () => {
    // Arrange
    const service = createService();
    const node = createNode({
      metadata: {isMedia: true, mimeType: 'audio/mpeg', mediaInfo: {duration: '01:00:00'}}
    } as unknown as Partial<FileExplorerFileNode>);
    await setSession(createSession(otherDevice, 0, node));

    // Act
    audio.duration = 3599;
    audio.ondurationchange?.();
    const serverLonger = await firstValueFrom(service.duration$);
    audio.duration = 3605;
    audio.ondurationchange?.();
    const clientLonger = await firstValueFrom(service.duration$);

    // Assert
    expect(serverLonger).toBe(3600);
    expect(clientLonger).toBe(3605);
  });

  it('currentState_OtherDeviceMoved_UpdatesLocalPosition', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(otherDevice, 10));

    // Act
    repository.currentState$.next(new PlaybackState(77, otherDevice, true));

    // Assert
    expect(service.currentTime).toBe(77);
    expect(audio.currentTime).toBe(77);
  });

  it('timeUpdate_WhilePlaying_ReportsPositionEvery600ms', async () => {
    // Arrange
    vi.useFakeTimers({toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout']});
    createService();
    await setSession(createSession(thisDevice, 30));

    // Act
    audio.currentTime = 31;
    audio.ontimeupdate?.();
    await vi.advanceTimersByTimeAsync(600);

    // Assert
    expect(repository.updatePlaybackState).toHaveBeenCalledWith(31);
    expect(repository.setDevicePlayingStateCurrentTime).toHaveBeenCalledWith(31);
  });

  it('timeUpdate_WhilePaused_ReportsNothing', async () => {
    // Arrange
    vi.useFakeTimers({toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout']});
    createService();
    await setSession(createSession(otherDevice, 30));

    // Act
    audio.currentTime = 31;
    audio.ontimeupdate?.();
    await vi.advanceTimersByTimeAsync(1200);

    // Assert
    expect(repository.updatePlaybackState).not.toHaveBeenCalled();
  });

  it('currentSession_Cleared_ResetsAudioAndPlayerState', async () => {
    // Arrange
    createService();
    await setSession(createSession(otherDevice, 30));

    // Act
    await setSession(null);

    // Assert
    expect(audio.src).toBe('');
    expect(audio.load).toHaveBeenCalled();
    expect(audioPlayerState.state.node).toBeUndefined();
  });

  it('ended_MarksSessionEnded', () => {
    // Arrange
    createService();

    // Act
    audio.onended?.();

    // Assert
    expect(sessionService.setSessionEnded).toHaveBeenCalledTimes(1);
  });

  it('playing$_OtherPlaybackDevice_FollowsSessionPlayingState', async () => {
    // Arrange
    const service = createService();
    await setSession(createSession(otherDevice));
    const emitted: boolean[] = [];
    service.playing$.subscribe(p => emitted.push(p));

    // Act
    repository.currentSessionPlaying$.next(true);

    // Assert
    expect(emitted).toEqual([false, true]);
  });

  it('audioControlsDisabled$_Disconnected_IsDisabled', async () => {
    // Arrange
    const service = createService();

    // Act
    connected$.next(false);

    // Assert
    expect(await firstValueFrom(service.audioControlsDisabled$)).toBe(true);
  });
});
