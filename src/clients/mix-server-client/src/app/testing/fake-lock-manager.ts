/** The browser's Web Locks as every tab of an origin shares them: one holder at a time, granted in request order. */
export class FakeLockManager {
  private _queue: Promise<void> = Promise.resolve();

  public request<T>(_name: string, options: {signal?: AbortSignal}, callback: () => Promise<T>): Promise<T> {
    const previous = this._queue;
    let release!: () => void;
    this._queue = new Promise<void>(resolve => (release = resolve));

    return new Promise<T>((resolve, reject) => {
      const signal = options.signal;
      const abort = () => reject(signal?.reason);
      signal?.addEventListener('abort', abort);

      void previous.then(() => {
        signal?.removeEventListener('abort', abort);
        if (signal?.aborted) {
          release();
          return;
        }

        callback().then(resolve, reject).finally(release);
      });
    });
  }

  /** Holds the lock until the returned function is called, like a tab frozen mid-refresh. */
  public hold(name: string): () => void {
    let release!: () => void;
    void this.request(name, {}, () => new Promise<void>(resolve => (release = resolve)));
    return () => release();
  }
}
