import {Injectable} from '@angular/core';
import {Observable, Subject} from 'rxjs';

const storageKey = 'unreliableDirectPlayback';

/**
 * Files this browser plays directly but reports another duration for than the server knows, so it also seeks to the
 * wrong place (Safari does for Ogg Opus: WebKit bug 293310). They count as unplayable on this device until a transcode
 * exists. Remembered across reloads, because the browser would misread them again.
 */
@Injectable({
  providedIn: 'root'
})
export class UnreliablePlaybackRepositoryService {
  private _changed$ = new Subject<void>();

  public readonly fileKeys = new Set<string>(this.load());

  public get changed$(): Observable<void> {
    return this._changed$.asObservable();
  }

  /** Returns false when the file was already known. */
  public add(fileKey: string): boolean {
    if (this.fileKeys.has(fileKey)) {
      return false;
    }

    this.fileKeys.add(fileKey);
    this.save();
    this._changed$.next();
    return true;
  }

  private load(): string[] {
    try {
      const keys = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(keys) ? keys : [];
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...this.fileKeys]));
    } catch {
      // Without storage the file is only remembered until the page is reloaded.
    }
  }
}
