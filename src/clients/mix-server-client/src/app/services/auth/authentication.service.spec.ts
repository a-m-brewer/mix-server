import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {firstValueFrom, Observable, of, Subject, throwError} from 'rxjs';
import {Router} from '@angular/router';
import {
  ApiException,
  LoginCommandResponse,
  LoginUserCommand,
  RefreshUserCommand,
  RefreshUserResponse,
  UserClient
} from '../../generated-clients/mix-server-clients';
import {UserApiService} from '../api.service';
import {LoadingRepositoryService} from '../repositories/loading-repository.service';
import {RoleRepositoryService} from '../repositories/role-repository.service';
import {ToastService} from '../toasts/toast-service';
import {PageRoutes} from '../../page-routes.enum';
import {createJwt} from '../../testing/jwt';
import {FakeLockManager} from '../../testing/fake-lock-manager';
import {AuthenticationService} from './authentication.service';
import {ServerConnectionState} from './enums/ServerConnectionState';

describe('AuthenticationService', () => {
  const now = new Date('2026-01-01T12:00:00Z');
  const tokenLifetimeMs = 10 * 60 * 1000;

  let userClient: {login: Mock; refresh: Mock; resetPassword: Mock};
  let router: {navigate: Mock};
  let roles: RoleRepositoryService;
  let toast: {error: Mock; logServerError: Mock};
  let locks: FakeLockManager;
  let service: AuthenticationService;

  const accessToken = (userId = 'user-1') => createJwt(new Date(Date.now() + tokenLifetimeMs), userId);
  const unauthorizedError = () => new ApiException('Unauthorized', 401, '', {}, null);
  const serverError = () => new ApiException('Server Error', 500, '', {}, null);
  const refreshResponse = (token = accessToken()) =>
    new RefreshUserResponse({
      accessToken: token,
      refreshToken: 'refresh-2',
      deviceId: 'device-1',
      roles: ['Owner'],
      passwordResetRequired: false
    });
  // A second tab of the same device: its own service and client, the same storage and locks.
  const createTab = () => {
    const client = {login: vi.fn(), refresh: vi.fn(), resetPassword: vi.fn()};
    const loading = {startLoading: vi.fn(), stopLoading: vi.fn()} as unknown as LoadingRepositoryService;
    const api = new UserApiService(client as unknown as UserClient, toast as unknown as ToastService, loading);
    const tab = new AuthenticationService(new RoleRepositoryService(), router as unknown as Router, toast as unknown as ToastService, api);
    return {client, tab};
  };
  // Like RefreshAsync: checks the refresh token when the request arrives and saves the rotated one when it commits,
  // with no lock in between; the reply reaches the tab later still.
  let serverRefreshToken = 'refresh-1';
  let issuedRefreshTokens = 1;
  const serverRefresh = (savedAfterMs: number, repliedAfterMs: number) => (command: RefreshUserCommand) =>
    new Observable<RefreshUserResponse>(subscriber => {
      const valid = command.refreshToken === serverRefreshToken;
      const rotated = `refresh-${++issuedRefreshTokens}`;
      setTimeout(() => {
        if (valid) {
          serverRefreshToken = rotated;
        }
      }, savedAfterMs);
      setTimeout(() => {
        if (!valid) {
          subscriber.error(unauthorizedError());
          return;
        }
        subscriber.next(
          new RefreshUserResponse({
            accessToken: accessToken(),
            refreshToken: rotated,
            deviceId: 'device-1',
            roles: [],
            passwordResetRequired: false
          })
        );
        subscriber.complete();
      }, repliedAfterMs);
    });
  const storeTokens = () => {
    localStorage.setItem('accessToken', accessToken());
    localStorage.setItem('refreshToken', 'refresh-1');
    localStorage.setItem('deviceId', 'device-1');
  };

  beforeEach(() => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'Date']});
    vi.setSystemTime(now);
    localStorage.clear();
    serverRefreshToken = 'refresh-1';
    issuedRefreshTokens = 1;
    locks = new FakeLockManager();
    Object.defineProperty(navigator, 'locks', {value: locks, configurable: true});

    userClient = {login: vi.fn(), refresh: vi.fn(), resetPassword: vi.fn()};
    router = {navigate: vi.fn().mockResolvedValue(true)};
    roles = new RoleRepositoryService();
    toast = {error: vi.fn(), logServerError: vi.fn()};
    const loading = {startLoading: vi.fn(), stopLoading: vi.fn()} as unknown as LoadingRepositoryService;
    const api = new UserApiService(userClient as unknown as UserClient, toast as unknown as ToastService, loading);

    service = new AuthenticationService(roles, router as unknown as Router, toast as unknown as ToastService, api);
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    delete (navigator as {locks?: unknown}).locks;
  });

  it('login_Success_StoresTokensAndConnects', async () => {
    // Arrange
    const token = accessToken('user-42');
    localStorage.setItem('deviceId', 'existing-device');
    userClient.login.mockReturnValue(
      of(
        new LoginCommandResponse({
          accessToken: token,
          refreshToken: 'refresh-1',
          deviceId: 'device-1',
          roles: ['Owner'],
          passwordResetRequired: false
        })
      )
    );

    // Act
    await service.login('adam', 'secret');

    // Assert
    const command = userClient.login.mock.calls[0][0] as LoginUserCommand;
    expect(command.username).toBe('adam');
    expect(command.password).toBe('secret');
    expect(command.deviceId).toBe('existing-device');
    expect(localStorage.getItem('accessToken')).toBe(token);
    expect(localStorage.getItem('refreshToken')).toBe('refresh-1');
    expect(service.deviceId).toBe('device-1');
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Connected);
    expect(await firstValueFrom(roles.inRole$('Owner'))).toBe(true);
    expect(await firstValueFrom(service.currentUserId$)).toBe('user-42');
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Files]);
  });

  it('login_PasswordResetRequired_AwaitsResetAndNavigatesToReset', async () => {
    // Arrange
    userClient.login.mockReturnValue(
      of(
        new LoginCommandResponse({
          accessToken: accessToken(),
          refreshToken: 'refresh-1',
          deviceId: 'device-1',
          roles: [],
          passwordResetRequired: true
        })
      )
    );

    // Act
    await service.login('adam', 'secret');

    // Assert
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.AwaitingPasswordReset);
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.ResetPassword], {state: {loginPassword: 'secret'}});
  });

  it('login_Unauthorized_StoresNothingAndNavigatesToLogin', async () => {
    // Arrange
    userClient.login.mockReturnValue(throwError(() => unauthorizedError()));

    // Act
    await service.login('adam', 'wrong');

    // Assert
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Unauthorized);
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('login_NetworkError_IsDisconnected', async () => {
    // Arrange
    userClient.login.mockReturnValue(throwError(() => new TypeError('Failed to fetch')));

    // Act
    await service.login('adam', 'secret');

    // Assert
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Disconnected);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('initialize_NoStoredTokens_IsUnauthorizedWithoutCallingServer', async () => {
    // Act
    const state = await service.initialize();

    // Assert
    expect(state).toBe(ServerConnectionState.Unauthorized);
    expect(userClient.refresh).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('initialize_StoredTokens_RefreshesWithStoredValuesAndConnects', async () => {
    // Arrange
    storeTokens();
    const storedAccessToken = localStorage.getItem('accessToken');
    const newToken = accessToken();
    userClient.refresh.mockReturnValue(of(refreshResponse(newToken)));

    // Act
    const state = await service.initialize();

    // Assert
    const command = userClient.refresh.mock.calls[0][0] as RefreshUserCommand;
    expect(command.accessToken).toBe(storedAccessToken);
    expect(command.refreshToken).toBe('refresh-1');
    expect(command.deviceId).toBe('device-1');
    expect(state).toBe(ServerConnectionState.Connected);
    expect(service.accessToken?.value).toBe(newToken);
    expect(localStorage.getItem('refreshToken')).toBe('refresh-2');
  });

  it('initialize_RefreshUnauthorized_IsUnauthorizedAndNavigatesToLogin', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(throwError(() => unauthorizedError()));

    // Act
    const state = await service.initialize();

    // Assert
    expect(state).toBe(ServerConnectionState.Unauthorized);
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('initialize_Connected_RefreshesThirtySecondsBeforeExpiry', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(of(refreshResponse()));
    await service.initialize();
    userClient.refresh.mockClear();

    // Act
    await vi.advanceTimersByTimeAsync(tokenLifetimeMs - 30_000 - 1);
    const callsBeforeDue = userClient.refresh.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);

    // Assert
    expect(callsBeforeDue).toBe(0);
    expect(userClient.refresh).toHaveBeenCalledTimes(1);
  });

  it('scheduledRefresh_Unauthorized_LogsOutAndStopsRefreshing', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(of(refreshResponse()));
    await service.initialize();
    userClient.refresh.mockReturnValue(throwError(() => unauthorizedError()));
    userClient.refresh.mockClear();

    // Act
    await vi.advanceTimersByTimeAsync(tokenLifetimeMs);
    await vi.advanceTimersByTimeAsync(tokenLifetimeMs);

    // Assert
    expect(userClient.refresh).toHaveBeenCalledTimes(1);
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Unauthorized);
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('scheduledRefresh_ServerError_DisconnectsAndRetriesAfterFiveSeconds', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(of(refreshResponse()));
    await service.initialize();
    userClient.refresh.mockReturnValue(throwError(() => serverError()));
    await vi.advanceTimersByTimeAsync(tokenLifetimeMs - 30_000);
    userClient.refresh.mockClear();

    // Act
    await vi.advanceTimersByTimeAsync(5_000);

    // Assert
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Disconnected);
    expect(userClient.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{accessToken: 'a', refreshToken: 'r', deviceId: 'd'}, 'accessToken=true refreshToken=true deviceId=true'],
    [{refreshToken: 'r', deviceId: 'd'}, 'accessToken=false refreshToken=true deviceId=true'],
    [{}, 'accessToken=false refreshToken=false deviceId=false']
  ])('storedKeysSummary_%j_NamesWhichKeysArePresentWithoutTheirValues', (stored, expected) => {
    // Arrange
    localStorage.clear();
    Object.entries(stored).forEach(([key, value]) => localStorage.setItem(key, value));

    // Act
    const summary = service.storedKeysSummary;

    // Assert
    expect(summary).toBe(expected);
  });

  it('logout_Connected_ClearsTokensCancelsRefreshAndNavigatesToLogin', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(of(refreshResponse()));
    await service.initialize();
    userClient.refresh.mockClear();

    // Act
    service.logout();
    await vi.advanceTimersByTimeAsync(tokenLifetimeMs * 2);

    // Assert
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(service.accessToken).toBeNull();
    expect(await firstValueFrom(service.currentUserId$)).toBeUndefined();
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Unauthorized);
    expect(userClient.refresh).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('performTokenRefreshAndScheduleRefresh_RefreshUnauthorized_IsUnauthorized', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(of(refreshResponse()));
    await service.initialize();
    userClient.refresh.mockReturnValue(throwError(() => unauthorizedError()));

    // Act
    await service.performTokenRefreshAndScheduleRefresh();

    // Assert
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Unauthorized);
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('performTokenRefreshAndScheduleRefresh_UnauthorizedAfterAnotherTabRotated_AdoptsStoredPairAndKeepsRefreshing', async () => {
    // Arrange
    storeTokens();
    const otherTabToken = accessToken('user-1');
    userClient.refresh.mockImplementationOnce(() => {
      // Another tab of this device refreshed first, so the server already rotated refresh-1.
      localStorage.setItem('accessToken', otherTabToken);
      localStorage.setItem('refreshToken', 'refresh-other-tab');
      return throwError(() => unauthorizedError());
    });

    // Act
    const result = await service.performTokenRefreshAndScheduleRefresh();
    userClient.refresh.mockReturnValue(of(refreshResponse()));
    await vi.advanceTimersByTimeAsync(tokenLifetimeMs - 30 * 1000);

    // Assert
    expect(result.state).toBe(ServerConnectionState.Connected);
    expect(userClient.refresh).toHaveBeenCalledTimes(2);
    expect((userClient.refresh.mock.calls[1][0] as RefreshUserCommand).refreshToken).toBe('refresh-other-tab');
    expect(toast.error).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('performTokenRefreshAndScheduleRefresh_UnauthorizedWithUnchangedStoredToken_IsUnauthorized', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(throwError(() => unauthorizedError()));

    // Act
    const result = await service.performTokenRefreshAndScheduleRefresh();

    // Assert
    expect(result.state).toBe(ServerConnectionState.Unauthorized);
    expect(localStorage.getItem('refreshToken')).toBe('refresh-1');
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('performTokenRefreshAndScheduleRefresh_ConcurrentCalls_ShareOneRefresh', async () => {
    // Arrange
    storeTokens();
    const pending = new Subject<RefreshUserResponse>();
    userClient.refresh.mockReturnValue(pending);
    const token = accessToken('user-2');

    // Act
    const results = [
      service.performTokenRefreshAndScheduleRefresh(),
      service.performTokenRefreshAndScheduleRefresh(),
      service.performTokenRefreshAndScheduleRefresh()
    ];
    await vi.advanceTimersByTimeAsync(0); // the refresh lock is granted asynchronously
    pending.next(refreshResponse(token));
    pending.complete();
    const states = (await Promise.all(results)).map(r => r.state);

    // Assert
    expect(userClient.refresh).toHaveBeenCalledTimes(1);
    expect(states).toEqual([ServerConnectionState.Connected, ServerConnectionState.Connected, ServerConnectionState.Connected]);
    expect(service.accessToken?.value).toBe(token);
  });

  it('performTokenRefreshAndScheduleRefresh_AfterRefreshSettles_RefreshesAgain', async () => {
    // Arrange
    storeTokens();
    userClient.refresh.mockReturnValue(of(refreshResponse()));
    await service.performTokenRefreshAndScheduleRefresh();

    // Act
    await service.performTokenRefreshAndScheduleRefresh();

    // Assert
    expect(userClient.refresh).toHaveBeenCalledTimes(2);
  });

  it('performTokenRefreshAndScheduleRefresh_TwoTabsRefreshAtOnce_BothStaySignedIn', async () => {
    // Arrange
    storeTokens();
    const {client: otherTabClient, tab: otherTab} = createTab();
    // The server commits the other tab's rotation last, but this tab's reply arrives last and is what storage keeps.
    userClient.refresh.mockImplementation(serverRefresh(10, 30));
    otherTabClient.refresh.mockImplementation(serverRefresh(20, 25));

    // Act
    const together = Promise.all([service.performTokenRefreshAndScheduleRefresh(), otherTab.performTokenRefreshAndScheduleRefresh()]);
    await vi.advanceTimersByTimeAsync(100);
    await together;
    const next = service.performTokenRefreshAndScheduleRefresh();
    await vi.advanceTimersByTimeAsync(100);

    // Assert
    expect((await next).state).toBe(ServerConnectionState.Connected);
    expect(localStorage.getItem('refreshToken')).toBe(serverRefreshToken);
    expect(router.navigate).not.toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('performTokenRefreshAndScheduleRefresh_AnotherTabHoldsTheRefreshLock_RefreshesAfterTenSeconds', async () => {
    // Arrange
    storeTokens();
    const release = locks.hold('mix-server-token-refresh');
    userClient.refresh.mockReturnValue(of(refreshResponse()));

    // Act
    const result = service.performTokenRefreshAndScheduleRefresh();
    await vi.advanceTimersByTimeAsync(9 * 1000);
    const calledBeforeTimeout = userClient.refresh.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);

    // Assert
    expect(calledBeforeTimeout).toBe(0);
    expect((await result).state).toBe(ServerConnectionState.Connected);
    expect(userClient.refresh).toHaveBeenCalledTimes(1);
    release();
  });

  it('setServerConnectionStatus_DisconnectedWhileUnauthorized_StaysUnauthorized', () => {
    // Arrange
    service.setServerConnectionStatus(ServerConnectionState.Unauthorized, 'test');

    // Act
    service.setServerConnectionStatus(ServerConnectionState.Disconnected, 'SignalR connection closed');

    // Assert
    expect(service.serverConnectionStatus).toBe(ServerConnectionState.Unauthorized);
  });

  it('connected$_StateChanges_EmitsOnlyDistinctValues', () => {
    // Arrange
    const emitted: boolean[] = [];
    service.connected$.subscribe(c => emitted.push(c));

    // Act
    service.setServerConnectionStatus(ServerConnectionState.Disconnected, 'a');
    service.setServerConnectionStatus(ServerConnectionState.Connected, 'b');
    service.setServerConnectionStatus(ServerConnectionState.AwaitingPasswordReset, 'c');
    service.setServerConnectionStatus(ServerConnectionState.Disconnected, 'd');

    // Assert
    expect(emitted).toEqual([false, true, false]);
  });
});
