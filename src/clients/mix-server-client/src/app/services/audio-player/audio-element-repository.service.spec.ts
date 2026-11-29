import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import Hls from 'hls.js';
import {AudioElementRepositoryService} from './audio-element-repository.service';

describe('AudioElementRepositoryService', () => {
  let service: AudioElementRepositoryService;
  let audio: HTMLAudioElement;
  let calls: string[];

  beforeEach(() => {
    calls = [];
    vi.spyOn(Hls.prototype, 'loadSource').mockImplementation(() => calls.push('hls.loadSource'));
    vi.spyOn(Hls.prototype, 'attachMedia').mockImplementation(() => calls.push('hls.attachMedia'));
    vi.spyOn(Hls.prototype, 'detachMedia').mockImplementation(() => calls.push('hls.detachMedia'));

    service = new AudioElementRepositoryService();
    audio = service.audio;
    // jsdom does not implement media playback; record calls instead.
    let currentTime = 0;
    Object.defineProperty(audio, 'currentTime', {
      get: () => currentTime,
      configurable: true,
      set: (value: number) => {
        currentTime = value;
        calls.push(`currentTime=${value}`);
      }
    });
    vi.spyOn(audio, 'load').mockImplementation(() => calls.push('load'));
    vi.spyOn(audio, 'pause').mockImplementation(() => calls.push('pause'));
    vi.spyOn(audio, 'play').mockImplementation(async () => {
      calls.push('play');
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('playFromTime_DirectStream_SetsSourceThenTimeThenPlays', async () => {
    // Arrange
    vi.spyOn(Hls, 'isSupported').mockReturnValue(true);

    // Act
    await service.playFromTime(42, 'https://mix.example/stream/1', false);

    // Assert
    expect(audio.src).toBe('https://mix.example/stream/1');
    expect(calls).toEqual(['load', 'pause', 'hls.detachMedia', 'currentTime=42', 'play']);
  });

  it('playFromTime_TranscodeWithHlsSupport_AttachesHls', async () => {
    // Arrange
    vi.spyOn(Hls, 'isSupported').mockReturnValue(true);

    // Act
    await service.playFromTime(0, 'https://mix.example/transcode/1', true);

    // Assert
    expect(Hls.prototype.loadSource).toHaveBeenCalledWith('https://mix.example/transcode/1');
    expect(Hls.prototype.attachMedia).toHaveBeenCalledWith(audio);
    expect(audio.getAttribute('src')).toBeNull();
  });

  it('attachHls_TranscodeWithoutHlsSupport_FallsBackToNativeSource', () => {
    // Arrange
    vi.spyOn(Hls, 'isSupported').mockReturnValue(false);

    // Act
    service.attachHls('https://mix.example/transcode/1', true);

    // Assert
    expect(Hls.prototype.loadSource).not.toHaveBeenCalled();
    expect(Hls.prototype.detachMedia).toHaveBeenCalled();
    expect(audio.src).toBe('https://mix.example/transcode/1');
  });

  it('playFromTime_TimeNotAppliedBeforeLoad_AppliesItOnLoadedMetadata', async () => {
    // Arrange: like iOS Safari, ignore currentTime until metadata has loaded.
    let metadataLoaded = false;
    let currentTime = 0;
    Object.defineProperty(audio, 'currentTime', {
      get: () => currentTime,
      set: (value: number) => {
        if (metadataLoaded) {
          currentTime = value;
        }
      }
    });

    // Act
    await service.playFromTime(90, 'https://mix.example/stream/1', false);
    metadataLoaded = true;
    audio.dispatchEvent(new Event('loadedmetadata'));
    const timeAfterMetadata = currentTime;
    currentTime = 5;
    audio.dispatchEvent(new Event('loadedmetadata'));

    // Assert
    expect(timeAfterMetadata).toBe(90);
    expect(currentTime).toBe(5); // the listener runs once
  });
});
