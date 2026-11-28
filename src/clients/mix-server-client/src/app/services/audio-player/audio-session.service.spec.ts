import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { FakeAudioElement } from "../../testing/fake-audio-element";
import { CurrentPlaybackSessionRepositoryService } from "../repositories/current-playback-session-repository.service";
import { PlaybackSession } from "../repositories/models/playback-session";
import { ToastService } from "../toasts/toast-service";
import { AudioElementRepositoryService } from "./audio-element-repository.service";
import { AudioSessionService } from "./audio-session.service";

describe('AudioSessionService', () => {
  let audio: FakeAudioElement;
  let mediaSession: { playbackState: string, metadata: unknown, setActionHandler: Mock, setPositionState: Mock };
  let toast: { error: Mock };
  let service: AudioSessionService;

  const handler = (action: string) =>
    mediaSession.setActionHandler.mock.calls.filter(([a]) => a === action).at(-1)?.[1];

  beforeEach(() => {
    audio = new FakeAudioElement();
    mediaSession = { playbackState: 'none', metadata: null, setActionHandler: vi.fn(), setPositionState: vi.fn() };
    // jsdom has no Media Session API.
    vi.stubGlobal('navigator', { ...navigator, mediaSession });
    vi.stubGlobal('MediaMetadata', class { constructor(public init: { title: string }) { } });
    toast = { error: vi.fn() };

    service = new AudioSessionService(
      { audio: audio.asAudio() } as AudioElementRepositoryService,
      { currentSession: { currentNode: { path: { fileName: 'mix.mp3' } } } as PlaybackSession } as CurrentPlaybackSessionRepositoryService,
      toast as unknown as ToastService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('createMetadata_UsesCurrentFileName', () => {
    // Act
    service.createMetadata();

    // Assert
    expect(mediaSession.metadata).toEqual({ init: { title: 'mix.mp3' } });
  });

  it('setPlayingAndPaused_UpdatePlaybackState', () => {
    // Act
    service.setPlaying();
    const playing = mediaSession.playbackState;
    service.setPaused();

    // Assert
    expect(playing).toBe('playing');
    expect(mediaSession.playbackState).toBe('paused');
  });

  it('withSeekTo_SeekAction_MovesAudioAndUpdatesPosition', () => {
    // Arrange
    audio.duration = 300;
    service.withSeekTo();

    // Act
    handler('seekto')({ action: 'seekto', seekTime: 120 });

    // Assert
    expect(audio.currentTime).toBe(120);
    expect(mediaSession.setPositionState).toHaveBeenCalledWith({ duration: 300, playbackRate: 1, position: 120 });
  });

  it('withSeekTo_BrowserRejectsAction_ShowsError', () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mediaSession.setActionHandler.mockImplementation(() => { throw new TypeError('seekto'); });

    // Act
    service.withSeekTo();

    // Assert
    expect(toast.error).toHaveBeenCalledWith('Seeking is not supported by browser', 'Seek unsupported');
  });
});
