// Spec-only stand-in for HTMLAudioElement: plain fields plus vi.fn() media
// methods, so nothing loads or plays. Not part of the app build.
import {vi} from 'vitest';

export class FakeAudioElement {
  public currentTime = 0;
  public duration = NaN;
  public paused = true;
  public volume = 1;
  public muted = false;
  public playbackRate = 1;
  public src = '';
  public readyState = 0;
  public networkState = 0;
  public error: {code: number} | null = null;

  public ontimeupdate: (() => void) | null = null;
  public onended: (() => void) | null = null;
  public ondurationchange: (() => void) | null = null;
  public onerror: (() => void) | null = null;

  public play = vi.fn(async () => {
    this.paused = false;
  });
  public pause = vi.fn(() => {
    this.paused = true;
  });
  public load = vi.fn();
  public canPlayType = vi.fn((_mimeType: string) => '');
  public addEventListener = vi.fn((type: string, listener: () => void) => {
    this._listeners.set(type, [...(this._listeners.get(type) ?? []), listener]);
  });
  public removeEventListener = vi.fn((type: string, listener: () => void) => {
    this._listeners.set(
      type,
      (this._listeners.get(type) ?? []).filter(l => l !== listener)
    );
  });

  private _listeners = new Map<string, Array<() => void>>();

  /** Fires the listeners added with addEventListener, like the browser does for a media element event. */
  public emit(type: string): void {
    [...(this._listeners.get(type) ?? [])].forEach(listener => listener());
  }

  public asAudio(): HTMLAudioElement {
    return this as unknown as HTMLAudioElement;
  }
}
