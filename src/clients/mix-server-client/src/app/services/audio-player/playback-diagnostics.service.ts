import {Injectable} from '@angular/core';
import {AudioElementRepositoryService} from './audio-element-repository.service';
import {LoggingService} from '../logging.service';

// Media element events that explain a position jump after the fact. They go to the server log through
// LoggingService because the page cannot be inspected while a phone is locked in a pocket.
const loggedEvents = ['seeking', 'seeked', 'waiting', 'stalled', 'emptied', 'error'] as const;
type LoggedEvent = (typeof loggedEvents)[number];

// A seek the app asked for raises `seeking` within moments of the call (iOS can wait for the metadata); a `seeking`
// with no such call in this window was not started by the app.
const appSeekWindowMs = 3000;

// waiting and stalled repeat while a stream buffers: one line per window keeps the volume low.
const repeatingEvents: LoggedEvent[] = ['waiting', 'stalled'];
const repeatingEventWindowMs = 5000;

interface AppSeek {
  reason: string;
  at: number;
}

@Injectable({
  providedIn: 'root'
})
export class PlaybackDiagnosticsService {
  private _lastPosition = 0;
  private _seekFrom: number | null = null;
  private _seekSource = 'unprompted';
  private _appSeek: AppSeek | null = null;
  private _lastLoggedAt = new Map<LoggedEvent, number>();

  constructor(
    private _audioElementRepository: AudioElementRepositoryService,
    private _loggingService: LoggingService
  ) {
    this.audio.addEventListener('timeupdate', () => {
      this._lastPosition = this.audio.currentTime;
    });

    loggedEvents.forEach(type => this.audio.addEventListener(type, () => this.onMediaEvent(type)));
  }

  /** Marks that app code is about to move the audio element, so the `seeking` that follows is not "unprompted". */
  public noteAppSeek(reason: string): void {
    this._appSeek = {reason, at: Date.now()};
  }

  /** Lock screen, AirPods and other remote controls: logged even when the app then ignores the request. */
  public logRemoteSeek(seekTime: number | undefined, fastSeek: boolean | undefined): void {
    this.noteAppSeek('remote-seekto');
    this._loggingService.info(`[playback] remote seekto seekTime=${seekTime} fast=${!!fastSeek} ${this.describe(this._lastPosition)}`);
  }

  /** Browser and server disagree on how long a directly played file is, so seeking it would land in the wrong place. */
  public logDurationMismatch(browserDuration: number, serverDuration: number, mimeType: string): void {
    const difference = ((browserDuration - serverDuration) / serverDuration) * 100;
    this._loggingService.warning(
      `[playback] duration mismatch browser=${this.round(browserDuration)} server=${this.round(serverDuration)} ` +
        `diff=${difference.toFixed(1)}% mime=${mimeType} ua="${navigator.userAgent}" t=${new Date().toISOString()}`
    );
  }

  private onMediaEvent(type: LoggedEvent): void {
    if (this.isRepeatedTooSoon(type)) {
      return;
    }

    const previous = this.previousPosition(type);
    const extra = this.extra(type);
    const message = `[playback] ${type}${extra} ${this.describe(previous)}`;

    if (type === 'error') {
      this._loggingService.error(message);
    } else if (repeatingEvents.includes(type) || (this._seekSource === 'unprompted' && (type === 'seeking' || type === 'seeked'))) {
      this._loggingService.warning(message);
    } else {
      this._loggingService.info(message);
    }

    if (type === 'seeked') {
      this._seekFrom = null;
      this._lastPosition = this.audio.currentTime;
    }
  }

  private previousPosition(type: LoggedEvent): number {
    if (type === 'seeking') {
      // timeupdate may already have moved _lastPosition by the time `seeked` arrives, so the position before the
      // first `seeking` is kept until then.
      this._seekFrom ??= this._lastPosition;
      this._seekSource = this.currentSeekSource();
    }

    return type === 'seeking' || type === 'seeked' ? (this._seekFrom ?? this._lastPosition) : this._lastPosition;
  }

  private currentSeekSource(): string {
    const appSeek = this._appSeek;
    return appSeek && Date.now() - appSeek.at <= appSeekWindowMs ? `app:${appSeek.reason}` : 'unprompted';
  }

  private extra(type: LoggedEvent): string {
    if (type === 'seeking' || type === 'seeked') {
      return ` src=${this._seekSource}`;
    }

    // Only the code: MediaError.message can carry the stream URL, which includes its signed key.
    return type === 'error' ? ` code=${this.audio.error?.code ?? 'none'}` : '';
  }

  private isRepeatedTooSoon(type: LoggedEvent): boolean {
    if (!repeatingEvents.includes(type)) {
      return false;
    }

    const now = Date.now();
    const last = this._lastLoggedAt.get(type);
    if (last !== undefined && now - last < repeatingEventWindowMs) {
      return true;
    }

    this._lastLoggedAt.set(type, now);
    return false;
  }

  private describe(previous: number): string {
    const audio = this.audio;
    return [
      `pos=${this.round(audio.currentTime)}`,
      `prev=${this.round(previous)}`,
      `dur=${this.round(audio.duration)}`,
      `paused=${audio.paused}`,
      `ready=${audio.readyState}`,
      `net=${audio.networkState}`,
      `vis=${document.visibilityState}`,
      // The line can reach the server long after the event when the socket was down.
      `t=${new Date().toISOString()}`
    ].join(' ');
  }

  private round(value: number): number {
    return Math.round(value * 1000) / 1000;
  }

  private get audio(): HTMLAudioElement {
    return this._audioElementRepository.audio;
  }
}
