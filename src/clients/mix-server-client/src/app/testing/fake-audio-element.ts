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

  public ontimeupdate: (() => void) | null = null;
  public onended: (() => void) | null = null;
  public ondurationchange: (() => void) | null = null;

  public play = vi.fn(async () => {
    this.paused = false;
  });
  public pause = vi.fn(() => {
    this.paused = true;
  });
  public load = vi.fn();
  public canPlayType = vi.fn((_mimeType: string) => '');
  public addEventListener = vi.fn();
  public removeEventListener = vi.fn();

  public asAudio(): HTMLAudioElement {
    return this as unknown as HTMLAudioElement;
  }
}
