import {Inject, Injectable} from '@angular/core';
import {SignalrConnectionFactoryService} from "./signalr-connection-factory.service";
import {MIXSERVER_BASE_URL} from "../../generated-clients/mix-server-clients";
import {HubConnection, HubConnectionState} from "@microsoft/signalr";
import {Observable, Subject} from "rxjs";
import {SessionSignalrClientService} from "./session-signalr-client.service";
import {QueueSignalrClientService} from "./queue-signalr-client.service";
import {FolderSignalrClientService} from "./folder-signalr-client.service";
import {DevicesSignalrClientService} from "./devices-signalr-client.service";
import {AuthenticationService} from "../auth/authentication.service";
import {ServerConnectionState} from "../auth/enums/ServerConnectionState";
import {UserSignalrClientService} from "./user-signalr-client.service";
import {LogSignalrClientService} from "./log-signalr-client.service";

@Injectable({
  providedIn: 'root'
})
export class MixServerSignalrConnectionServiceService {
  private readonly _baseUrl: string;
  private _connection: HubConnection | undefined;
  private _connected$ = new Subject<void>();

  constructor(private _authService: AuthenticationService,
              private _signalRConnectionFactory: SignalrConnectionFactoryService,
              private _deviceClient: DevicesSignalrClientService,
              private _folderClient: FolderSignalrClientService,
              private _logClient: LogSignalrClientService,
              private _queueClient: QueueSignalrClientService,
              private _sessionClient: SessionSignalrClientService,
              private _userClient: UserSignalrClientService,
              @Inject(MIXSERVER_BASE_URL) baseUrl: string) {
    this._baseUrl = baseUrl;
  }
  /**
   * Emits once the connection is started or reconnected: events sent before then (e.g. MediaInfoUpdated for a
   * folder requested while connecting, or while the server restarted) were never received.
   */
  public get connected$(): Observable<void> {
    return this._connected$.asObservable();
  }

  public async connect(): Promise<void> {
    this._connection = this._signalRConnectionFactory.buildConnection(`${this._baseUrl}/callbacks`);
    this._connection.onclose(err => {
      console.error(err);
      this._authService.setServerConnectionStatus(ServerConnectionState.Disconnected, 'SignalR connection closed');
    });
    this._connection.onreconnecting(err => {
      console.error(err);
      this._authService.setServerConnectionStatus(ServerConnectionState.Disconnected, 'SignalR connection reconnecting');
    });
    this._connection.onreconnected(() => this.onConnected());
    this.registerClientMethods();

    await this._connection.start()
      .then(() => this.onConnected())
      .catch(() => this._authService.setServerConnectionStatus(ServerConnectionState.Disconnected, 'Failed to start SignalR connection'));
  }

  public async disconnect(): Promise<void> {
    if (!this._connection || this._connection.state === HubConnectionState.Disconnected) {
      return;
    }

    await this._connection.stop();
    this._connection = undefined;
  }

  private onConnected(): void {
    this._folderClient.handleConnected();
    this._connected$.next();
  }

  private registerClientMethods(): void {
    if (!this._connection) {
      return;
    }

    this._deviceClient.registerMethods(this._connection);
    this._folderClient.registerMethods(this._connection);
    this._logClient.registerMethods(this._connection);
    this._queueClient.registerMethods(this._connection);
    this._sessionClient.registerMethods(this._connection);
    this._userClient.registerMethods(this._connection);
  }
}
