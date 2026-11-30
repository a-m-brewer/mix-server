import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {Subject} from 'rxjs';
import {LogLevel} from '../generated-clients/mix-server-clients';
import {AuthenticationService} from './auth/authentication.service';
import {ServerConnectionState} from './auth/enums/ServerConnectionState';
import {ServerConnectionStateEvent} from './auth/models/server-connection-state-event';
import {LoggingService} from './logging.service';
import {LogSignalrClientService} from './signalr/log-signalr-client.service';
import {MixServerSignalrConnectionServiceService} from './signalr/mix-server-signalr-connection-service.service';

describe('LoggingService', () => {
  let logClient: {connected: boolean; log: Mock};
  let connected$: Subject<void>;
  let authState$: Subject<ServerConnectionStateEvent>;
  let service: LoggingService;

  beforeEach(() => {
    logClient = {connected: true, log: vi.fn()};
    connected$ = new Subject<void>();
    authState$ = new Subject<ServerConnectionStateEvent>();
    service = new LoggingService(
      {
        serverConnectionStateEvent$: authState$.asObservable(),
        storedKeysSummary: 'accessToken=false refreshToken=false deviceId=false'
      } as unknown as AuthenticationService,
      logClient as unknown as LogSignalrClientService,
      {connected$: connected$.asObservable()} as unknown as MixServerSignalrConnectionServiceService
    );
  });

  it('info_Connected_SendsAtOnce', () => {
    // Act
    service.info('hello');

    // Assert
    expect(logClient.log).toHaveBeenCalledWith(LogLevel.Information, 'hello');
  });

  it('log_Levels_AreSentAsGiven', () => {
    // Act
    service.debug('d');
    service.warning('w');
    service.error('e');

    // Assert
    expect(logClient.log.mock.calls).toEqual([
      [LogLevel.Debug, 'd'],
      [LogLevel.Warning, 'w'],
      [LogLevel.Error, 'e']
    ]);
  });

  it('log_SocketDown_BuffersUntilReconnectThenSendsInOrder', () => {
    // Arrange
    logClient.connected = false;
    service.info('first');
    service.error('second');

    // Act
    const sentBeforeReconnect = logClient.log.mock.calls.length;
    logClient.connected = true;
    connected$.next();

    // Assert
    expect(sentBeforeReconnect).toBe(0);
    expect(logClient.log.mock.calls).toEqual([
      [LogLevel.Information, 'first'],
      [LogLevel.Error, 'second']
    ]);
  });

  it('log_Flushed_IsNotSentAgainOnNextReconnect', () => {
    // Arrange
    logClient.connected = false;
    service.info('once');
    logClient.connected = true;
    connected$.next();

    // Act
    connected$.next();

    // Assert
    expect(logClient.log).toHaveBeenCalledTimes(1);
  });

  it('log_SocketDown_KeepsOnlyTheNewestFiftyLines', () => {
    // Arrange
    logClient.connected = false;
    for (let i = 0; i < 60; i++) {
      service.info(`line ${i}`);
    }

    // Act
    logClient.connected = true;
    connected$.next();

    // Assert
    expect(logClient.log).toHaveBeenCalledTimes(50);
    expect(logClient.log.mock.calls[0][1]).toBe('line 10');
    expect(logClient.log.mock.calls[49][1]).toBe('line 59');
  });

  it('log_StillDownOnConnectedEvent_KeepsTheBuffer', () => {
    // Arrange
    logClient.connected = false;
    service.info('kept');
    connected$.next();

    // Act
    logClient.connected = true;
    connected$.next();

    // Assert
    expect(logClient.log).toHaveBeenCalledOnce();
    expect(logClient.log).toHaveBeenCalledWith(LogLevel.Information, 'kept');
  });

  it('unauthorized_LogsReasonAndStoredKeysAsWarning', () => {
    // Act
    authState$.next(new ServerConnectionStateEvent(ServerConnectionState.Unauthorized, 'No Access Token, Refresh Token, or Device Id'));

    // Assert
    expect(logClient.log).toHaveBeenCalledOnce();
    expect(logClient.log.mock.calls[0][0]).toBe(LogLevel.Warning);
    expect(logClient.log.mock.calls[0][1]).toMatch(
      /^\[auth\] signed out reason="No Access Token, Refresh Token, or Device Id" accessToken=false refreshToken=false deviceId=false vis=\w+ t=\d{4}-/
    );
  });

  it('unauthorized_SocketDown_IsSentAfterTheNextLogin', () => {
    // Arrange
    logClient.connected = false;
    authState$.next(new ServerConnectionStateEvent(ServerConnectionState.Unauthorized, 'Logged Out'));

    // Act
    logClient.connected = true;
    connected$.next();

    // Assert
    expect(logClient.log.mock.calls.map(([, message]) => message)).toEqual([
      expect.stringContaining('[auth] signed out reason="Logged Out"')
    ]);
  });

  it.each([ServerConnectionState.Connected, ServerConnectionState.Disconnected, ServerConnectionState.Initializing])(
    'authState_%s_IsNotLogged',
    state => {
      // Act
      authState$.next(new ServerConnectionStateEvent(state, 'anything'));

      // Assert
      expect(logClient.log).not.toHaveBeenCalled();
    }
  );

  it('log_ClientThrows_DoesNotThrow', () => {
    // Arrange
    logClient.log.mockImplementation(() => {
      throw new Error('send failed');
    });

    // Act / Assert
    expect(() => service.error('boom')).not.toThrow();
  });
});
