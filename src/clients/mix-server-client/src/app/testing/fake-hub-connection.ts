// Spec-only fake of @microsoft/signalr's HubConnection: records handlers so a
// spec can fire hub events and lifecycle callbacks. Not part of the app build.
import {HubConnection, HubConnectionState} from '@microsoft/signalr';
import {vi} from 'vitest';

type Handler = (...args: any[]) => void;

export class FakeHubConnection {
  public state: HubConnectionState = HubConnectionState.Disconnected;
  public readonly handlers = new Map<string, Handler[]>();
  public readonly closeCallbacks: Array<(err?: Error) => void> = [];
  public readonly reconnectingCallbacks: Array<(err?: Error) => void> = [];
  public readonly reconnectedCallbacks: Array<(id?: string) => void> = [];

  public start = vi.fn(async () => {
    this.state = HubConnectionState.Connected;
  });
  public stop = vi.fn(async () => {
    this.state = HubConnectionState.Disconnected;
  });
  public send = vi.fn(async (_methodName: string, ..._args: any[]) => undefined);
  public invoke = vi.fn(async (_methodName: string, ..._args: any[]) => undefined);

  public on(methodName: string, handler: Handler): void {
    const handlers = this.handlers.get(methodName) ?? [];
    handlers.push(handler);
    this.handlers.set(methodName, handlers);
  }

  public onclose(callback: (err?: Error) => void): void {
    this.closeCallbacks.push(callback);
  }

  public onreconnecting(callback: (err?: Error) => void): void {
    this.reconnectingCallbacks.push(callback);
  }

  public onreconnected(callback: (id?: string) => void): void {
    this.reconnectedCallbacks.push(callback);
  }

  public handlerCount(methodName: string): number {
    return this.handlers.get(methodName)?.length ?? 0;
  }

  public emit(methodName: string, ...args: any[]): void {
    (this.handlers.get(methodName) ?? []).forEach(h => h(...args));
  }

  public fireClose(err?: Error): void {
    this.closeCallbacks.forEach(c => c(err));
  }

  public fireReconnecting(err?: Error): void {
    this.reconnectingCallbacks.forEach(c => c(err));
  }

  public fireReconnected(id?: string): void {
    this.reconnectedCallbacks.forEach(c => c(id));
  }

  public asHubConnection(): HubConnection {
    return this as unknown as HubConnection;
  }
}
