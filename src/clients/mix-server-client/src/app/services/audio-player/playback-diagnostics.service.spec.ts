import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {FakeAudioElement} from '../../testing/fake-audio-element';
import {LoggingService} from '../logging.service';
import {AudioElementRepositoryService} from './audio-element-repository.service';
import {PlaybackDiagnosticsService} from './playback-diagnostics.service';

describe('PlaybackDiagnosticsService', () => {
  let audio: FakeAudioElement;
  let logging: Record<'info' | 'warning' | 'error', Mock>;
  let service: PlaybackDiagnosticsService;

  const lines = (level: 'info' | 'warning' | 'error') => logging[level].mock.calls.map(([message]) => message as string);

  // The browser moves currentTime and fires timeupdate while playing.
  const play = (position: number) => {
    audio.currentTime = position;
    audio.emit('timeupdate');
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T10:53:12.345Z'));
    audio = new FakeAudioElement();
    audio.duration = 4402.58;
    audio.paused = false;
    audio.readyState = 4;
    audio.networkState = 1;
    logging = {info: vi.fn(), warning: vi.fn(), error: vi.fn()};

    service = new PlaybackDiagnosticsService(
      {audio: audio.asAudio()} as AudioElementRepositoryService,
      logging as unknown as LoggingService
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('seeking_NoAppSeek_WarnsUnpromptedWithPreviousPosition', () => {
    // Arrange
    play(2090.6);

    // Act
    audio.currentTime = 3100;
    audio.emit('seeking');

    // Assert
    expect(lines('warning')).toEqual([
      '[playback] seeking src=unprompted pos=3100 prev=2090.6 dur=4402.58 paused=false ready=4 net=1 vis=visible t=2026-11-30T10:53:12.345Z'
    ]);
  });

  it('seeking_AppSeekJustBefore_LogsAppSourceAtInfo', () => {
    // Arrange
    play(100);
    service.noteAppSeek('set-current-time');

    // Act
    audio.currentTime = 500;
    audio.emit('seeking');

    // Assert
    expect(lines('warning')).toEqual([]);
    expect(lines('info')).toEqual([expect.stringContaining('[playback] seeking src=app:set-current-time pos=500 prev=100 ')]);
  });

  it('seeking_AppSeekTooLongAgo_IsUnprompted', () => {
    // Arrange
    play(100);
    service.noteAppSeek('set-current-time');
    vi.advanceTimersByTime(3001);

    // Act
    audio.currentTime = 500;
    audio.emit('seeking');

    // Assert
    expect(lines('warning')).toEqual([expect.stringContaining('src=unprompted')]);
  });

  it('seeked_AfterTimeupdateMovedOn_StillReportsThePositionBeforeTheSeek', () => {
    // Arrange
    play(2090.6);
    audio.currentTime = 3100;
    audio.emit('seeking');
    audio.emit('timeupdate');

    // Act
    audio.emit('seeked');

    // Assert
    expect(lines('warning')[1]).toContain('[playback] seeked src=unprompted pos=3100 prev=2090.6 ');
  });

  it('seeking_AfterSeeked_UsesTheNewPositionAsPrevious', () => {
    // Arrange
    play(100);
    audio.currentTime = 200;
    audio.emit('seeking');
    audio.emit('seeked');

    // Act
    audio.currentTime = 900;
    audio.emit('seeking');

    // Assert
    expect(lines('warning')[2]).toContain('seeking src=unprompted pos=900 prev=200 ');
  });

  it('error_LogsCodeAtErrorLevelWithoutMessage', () => {
    // Arrange
    audio.error = {code: 3, message: 'https://mix.example/api/stream/abc?key=secret'} as {code: number};
    play(42);

    // Act
    audio.emit('error');

    // Assert
    expect(lines('error')).toEqual([expect.stringContaining('[playback] error code=3 pos=42 prev=42 ')]);
    expect(lines('error')[0]).not.toContain('secret');
  });

  it('error_NoMediaError_LogsNone', () => {
    // Act
    audio.emit('error');

    // Assert
    expect(lines('error')).toEqual([expect.stringContaining('error code=none ')]);
  });

  it.each(['waiting', 'stalled'])('%s_Repeating_LogsOncePerWindow', type => {
    // Act
    audio.emit(type);
    audio.emit(type);
    vi.advanceTimersByTime(4999);
    audio.emit(type);
    vi.advanceTimersByTime(1);
    audio.emit(type);

    // Assert
    expect(lines('warning')).toHaveLength(2);
    expect(lines('warning')[0]).toContain(`[playback] ${type} pos=0 `);
  });

  it('waitingAndStalled_HaveTheirOwnWindow', () => {
    // Act
    audio.emit('waiting');
    audio.emit('stalled');

    // Assert
    expect(lines('warning')).toHaveLength(2);
  });

  it('emptied_LogsAtInfo', () => {
    // Act
    audio.emit('emptied');

    // Assert
    expect(lines('info')).toEqual([expect.stringContaining('[playback] emptied pos=0 ')]);
  });

  it('timeupdate_IsNotLogged', () => {
    // Act
    play(10);

    // Assert
    expect(logging.info).not.toHaveBeenCalled();
    expect(logging.warning).not.toHaveBeenCalled();
  });

  it('logRemoteSeek_LogsRequestAndMarksTheFollowingSeekAsRemote', () => {
    // Arrange
    play(2090.6);

    // Act
    service.logRemoteSeek(3100, false);
    audio.currentTime = 3100;
    audio.emit('seeking');

    // Assert
    expect(lines('info')).toHaveLength(2);
    expect(lines('info')[0]).toContain('[playback] remote seekto seekTime=3100 fast=false pos=2090.6 prev=2090.6 ');
    expect(lines('info')[1]).toContain('[playback] seeking src=app:remote-seekto pos=3100 prev=2090.6 ');
  });

  it('logDurationMismatch_LogsBothDurationsDifferenceMimeAndUserAgentAsWarning', () => {
    // Act
    service.logDurationMismatch(3620.7, 4086.387, 'audio/ogg');

    // Assert
    expect(lines('warning')).toEqual([
      `[playback] duration mismatch browser=3620.7 server=4086.387 diff=-11.4% mime=audio/ogg ua="${navigator.userAgent}" t=2026-11-30T10:53:12.345Z`
    ]);
  });

  it('logRemoteSeek_NoSeekTime_IsStillLogged', () => {
    // Act
    service.logRemoteSeek(undefined, undefined);

    // Assert
    expect(lines('info')).toEqual([expect.stringContaining('remote seekto seekTime=undefined fast=false ')]);
  });
});
