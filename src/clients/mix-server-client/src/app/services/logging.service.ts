import {Injectable} from '@angular/core';
import {AuthenticationService} from './auth/authentication.service';
import {ServerConnectionState} from './auth/enums/ServerConnectionState';
import {LogSignalrClientService} from './signalr/log-signalr-client.service';
import {MixServerSignalrConnectionServiceService} from './signalr/mix-server-signalr-connection-service.service';
import {LogLevel} from '../generated-clients/mix-server-clients';

interface BufferedLog {
  level: LogLevel;
  message: string;
}

// A phone in a pocket freezes the page and drops the socket for minutes: the newest lines are kept for the reconnect.
const maxBufferedLogs = 50;

@Injectable({
  providedIn: 'root'
})
export class LoggingService {
  private _buffer: BufferedLog[] = [];

  constructor(
    private _authenticationService: AuthenticationService,
    private _logClient: LogSignalrClientService,
    private _signalRConnection: MixServerSignalrConnectionServiceService
  ) {
    this._signalRConnection.connected$.subscribe(() => this.flush());

    // Sent after the next login when the socket is gone: tells a deliberate logout from lost storage or a failed refresh.
    this._authenticationService.serverConnectionStateEvent$.subscribe(event => {
      if (event.state === ServerConnectionState.Unauthorized) {
        this.warning(
          `[auth] signed out reason="${event.reason}" ${this._authenticationService.storedKeysSummary} ` +
            `vis=${document.visibilityState} t=${new Date().toISOString()}`
        );
      }
    });
  }

  public debug(message: string) {
    this.log(LogLevel.Debug, message);
  }

  public info(message: string) {
    this.log(LogLevel.Information, message);
  }

  public warning(message: string) {
    this.log(LogLevel.Warning, message);
  }

  public error(message: string) {
    this.log(LogLevel.Error, message);
  }

  private log(level: LogLevel, message: string): void {
    try {
      if (!this._logClient.connected) {
        this.buffer(level, message);
        return;
      }

      this._logClient.log(level, message);
    } catch (e) {
      // Logging must never throw.
    }
  }

  private buffer(level: LogLevel, message: string): void {
    this._buffer.push({level, message});

    if (this._buffer.length > maxBufferedLogs) {
      this._buffer.shift();
    }
  }

  private flush(): void {
    this._buffer.splice(0).forEach(entry => this.log(entry.level, entry.message));
  }
}
