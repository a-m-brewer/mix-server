import {Injectable} from '@angular/core';
import {Router} from '@angular/router';
import {PageRoutes} from '../../page-routes.enum';
import {ApiException} from '../../generated-clients/mix-server-clients';
import {BehaviorSubject, distinctUntilChanged, map, Observable} from 'rxjs';
import {JwtToken} from './models/jwt-token';
import {
  LoginCommandResponse,
  LoginUserCommand,
  ProblemDetails,
  RefreshUserCommand,
  RefreshUserResponse,
  ResetPasswordCommand
} from '../../generated-clients/mix-server-clients';
import {ToastService} from '../toasts/toast-service';
import {ServerConnectionState} from './enums/ServerConnectionState';
import {RoleRepositoryService} from '../repositories/role-repository.service';
import {ServerConnectionStateEvent} from './models/server-connection-state-event';
import {UserApiService} from '../api.service';

@Injectable({
  providedIn: 'root'
})
export class AuthenticationService {
  private _connectionStatusBehaviourSubject$ = new BehaviorSubject<ServerConnectionStateEvent>(
    new ServerConnectionStateEvent(ServerConnectionState.Initializing, 'Class Initialization')
  );
  private _jwtTokenBehaviour$ = new BehaviorSubject<JwtToken | null>(null);

  private _refreshScheduleTimeout: number = 0;
  private _tokenRefresh: Promise<ServerConnectionStateEvent> | null = null;
  private _accessTokenKey: string = 'accessToken';
  private _refreshTokenKey: string = 'refreshToken';
  private _deviceIdKey: string = 'deviceId';
  private _refreshLockName: string = 'mix-server-token-refresh';

  constructor(
    private _rolesRepository: RoleRepositoryService,
    private _router: Router,
    private _toastService: ToastService,
    private _userClient: UserApiService
  ) {
    this.unauthorized$.subscribe(unauthorized => {
      if (unauthorized) {
        this._router
          .navigate([PageRoutes.Login])
          .catch(err => this._toastService.logServerError(err, 'Failed to navigate'))
          .then();
      }
    });
  }

  public get serverConnectionStateEvent(): ServerConnectionStateEvent {
    return this._connectionStatusBehaviourSubject$.getValue();
  }

  public get serverConnectionStateEvent$(): Observable<ServerConnectionStateEvent> {
    return this._connectionStatusBehaviourSubject$.asObservable();
  }

  public get serverConnectionStatus(): ServerConnectionState {
    return this._connectionStatusBehaviourSubject$.getValue().state;
  }

  public get serverConnectionStatus$(): Observable<ServerConnectionState> {
    return this._connectionStatusBehaviourSubject$.pipe(map(s => s.state));
  }

  public get connected$(): Observable<boolean> {
    return this._connectionStatusBehaviourSubject$.pipe(map(s => s.state === ServerConnectionState.Connected)).pipe(distinctUntilChanged());
  }

  public get connected(): boolean {
    return this.serverConnectionStatus === ServerConnectionState.Connected;
  }

  private get unauthorized$(): Observable<boolean> {
    return this._connectionStatusBehaviourSubject$
      .pipe(map(s => s.state === ServerConnectionState.Unauthorized))
      .pipe(distinctUntilChanged());
  }

  public setServerConnectionStatus(state: ServerConnectionState, reason: string) {
    const current = this.serverConnectionStateEvent;
    if (state === current.state) {
      return;
    }

    if (state === ServerConnectionState.Disconnected && current.state === ServerConnectionState.Unauthorized) {
      return;
    }

    this._connectionStatusBehaviourSubject$.next(new ServerConnectionStateEvent(state, reason));
  }

  public async initialize(): Promise<ServerConnectionState> {
    const result = await this.performTokenRefresh();
    this.setServerConnectionStatus(result.state, result.reason);

    if (this.serverConnectionStatus === ServerConnectionState.Unauthorized) {
      return this.serverConnectionStatus;
    }

    this.startScheduleRefresh();

    return this.serverConnectionStatus;
  }

  public async login(username: string, password: string): Promise<void> {
    const deviceId = this.deviceId ?? undefined;

    const result = await this._userClient.request(
      'Login',
      client =>
        client.login(
          new LoginUserCommand({
            username,
            password,
            deviceId
          })
        ),
      'Failed to login'
    );

    const response = result.result ?? this.handleAuthError(result.err);

    if (response instanceof LoginCommandResponse) {
      this.accessToken = new JwtToken(response.accessToken);
      this.refreshToken = response.refreshToken;
      this.deviceId = response.deviceId;
      this._rolesRepository.roles = response.roles;

      if (response.passwordResetRequired) {
        this.setServerConnectionStatus(ServerConnectionState.AwaitingPasswordReset, 'Password Reset Required');
        await this._router.navigate([PageRoutes.ResetPassword], {
          state: {
            loginPassword: password
          }
        });
      } else {
        this.setServerConnectionStatus(ServerConnectionState.Connected, 'Logged In');
        await this._router.navigate([PageRoutes.Files]);
      }

      this.startScheduleRefresh();

      return;
    }

    this.setServerConnectionStatus(response, 'Failed to login');
  }

  public async resetPassword(currentPassword: string, newPassword: string, newPasswordConfirmation: string): Promise<boolean> {
    const result = await this._userClient.request(
      'ResetPassword',
      client =>
        client.resetPassword(
          new ResetPasswordCommand({
            currentPassword,
            newPassword,
            newPasswordConfirmation
          })
        ),
      'Failed to reset password'
    );

    const success = !result.err;

    if (success) {
      this.setServerConnectionStatus(ServerConnectionState.Connected, 'Password Reset');
      await this._router.navigate([PageRoutes.Files]);
    }

    return success;
  }

  public logout(): void {
    this.cancelScheduledRefresh();
    this.accessToken = null;
    this.refreshToken = null;
    this.setServerConnectionStatus(ServerConnectionState.Unauthorized, 'Logged Out');
  }

  public get accessToken(): JwtToken | null {
    const localStorageAccessToken = localStorage.getItem(this._accessTokenKey);
    if (!localStorageAccessToken) {
      this.jwtToken = null;
      return null;
    }

    if (this.jwtToken === null || this.jwtToken.value !== localStorageAccessToken) {
      this.jwtToken = new JwtToken(localStorageAccessToken);
    }

    return this.jwtToken;
  }

  public get currentUserId$(): Observable<string | null | undefined> {
    return this._jwtTokenBehaviour$.pipe(map(m => m?.userId));
  }

  private set accessToken(value: JwtToken | null) {
    if (value) {
      this.jwtToken = value;
      localStorage.setItem(this._accessTokenKey, value.value);
    } else {
      this.jwtToken = null;
      localStorage.removeItem(this._accessTokenKey);
    }
  }

  private get jwtToken(): JwtToken | null {
    return this._jwtTokenBehaviour$.getValue();
  }

  private set jwtToken(token: JwtToken | null) {
    this._jwtTokenBehaviour$.next(token);
  }

  private get refreshToken(): string | null {
    return localStorage.getItem(this._refreshTokenKey);
  }

  private set refreshToken(value: string | null | undefined) {
    if (value) {
      localStorage.setItem(this._refreshTokenKey, value);
    } else {
      localStorage.removeItem(this._refreshTokenKey);
    }
  }

  /** Which sign-in values are in storage, for diagnostics: never the values themselves. */
  public get storedKeysSummary(): string {
    const stored = (key: string) => !!localStorage.getItem(key);
    return `accessToken=${stored(this._accessTokenKey)} refreshToken=${stored(this._refreshTokenKey)} deviceId=${stored(this._deviceIdKey)}`;
  }

  public get deviceId(): string | null | undefined {
    return localStorage.getItem(this._deviceIdKey);
  }

  private set deviceId(value: string | null | undefined) {
    if (value) {
      localStorage.setItem(this._deviceIdKey, value);
    } else {
      localStorage.removeItem(this._deviceIdKey);
    }
  }

  public async performTokenRefreshAndScheduleRefresh(): Promise<ServerConnectionStateEvent> {
    const status = await this.performTokenRefresh();
    this.setServerConnectionStatus(status.state, status.reason);

    if (status.state !== ServerConnectionState.Unauthorized) {
      this.startScheduleRefresh();
    }

    return status;
  }

  // One refresh in flight at a time, shared by every caller: the server rotates the refresh token, so a second
  // concurrent refresh with the same token would be rejected.
  private performTokenRefresh(): Promise<ServerConnectionStateEvent> {
    this._tokenRefresh ??= this.withRefreshLock(() => this.requestTokenRefresh()).finally(() => (this._tokenRefresh = null));
    return this._tokenRefresh;
  }

  // Tabs of this device share one stored refresh token, and their refresh timers fire together. Two refreshes with the
  // same token both succeed, but the server keeps one rotated token and storage the other, so the next refresh signs
  // out. Tabs take turns, each reading the stored token once it is its turn. A tab frozen while holding the lock (iOS
  // backgrounding) must not block this one, so after ten seconds it refreshes without the lock.
  private async withRefreshLock<T>(refresh: () => Promise<T>): Promise<T> {
    if (!navigator.locks) {
      return refresh();
    }

    const waiting = new AbortController();
    const timeout = setTimeout(() => waiting.abort(), 10 * 1000);

    try {
      return await navigator.locks.request(this._refreshLockName, {signal: waiting.signal}, () => {
        clearTimeout(timeout);
        return refresh();
      });
    } catch (err) {
      if (waiting.signal.aborted) {
        return refresh();
      }

      throw err;
    }
  }

  private async requestTokenRefresh(): Promise<ServerConnectionStateEvent> {
    const accessToken = this.accessToken;
    const refreshToken = this.refreshToken;
    const deviceId = this.deviceId;
    if (!accessToken || !refreshToken || !deviceId) {
      return new ServerConnectionStateEvent(ServerConnectionState.Unauthorized, 'No Access Token, Refresh Token, or Device Id');
    }

    const result = await this._userClient.request(
      'RefreshUser',
      client =>
        client.refresh(
          new RefreshUserCommand({
            accessToken: accessToken.value,
            refreshToken: refreshToken,
            deviceId: deviceId
          })
        ),
      undefined,
      {
        triggerLoading: false
      }
    );

    // Another tab of this device refreshed first, so the server already rotated the token this request sent:
    // use the pair that tab stored instead of logging out.
    if (
      (result.err instanceof ApiException || result.err instanceof ProblemDetails) &&
      result.err.status === 401 &&
      this.refreshToken &&
      this.refreshToken !== refreshToken &&
      this.accessToken
    ) {
      return new ServerConnectionStateEvent(ServerConnectionState.Connected, 'Token Refreshed by Another Tab');
    }

    const refreshResponse = result.result ?? this.handleAuthError(result.err);

    if (refreshResponse instanceof RefreshUserResponse) {
      const stringAccessToken = refreshResponse?.accessToken;

      this.accessToken = stringAccessToken ? new JwtToken(stringAccessToken) : null;
      this.refreshToken = refreshResponse?.refreshToken;
      this._rolesRepository.roles = refreshResponse?.roles ?? [];

      if (refreshResponse) {
        this.deviceId = refreshResponse.deviceId;
      }

      if (!this.accessToken || !this.refreshToken) {
        return new ServerConnectionStateEvent(ServerConnectionState.Unauthorized, 'Missing Access or Refresh Token');
      }

      if (refreshResponse?.passwordResetRequired ?? false) {
        await this._router.navigate([PageRoutes.ResetPassword]);
        return new ServerConnectionStateEvent(ServerConnectionState.AwaitingPasswordReset, 'Password Reset Required');
      }

      return new ServerConnectionStateEvent(ServerConnectionState.Connected, 'Token Refreshed');
    }

    return new ServerConnectionStateEvent(refreshResponse, 'Failed to refresh token');
  }

  private startScheduleRefresh(): void {
    this.cancelScheduledRefresh();
    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    const accessTokenExpiration = this.accessToken?.expires;
    const connectionStatus = this.serverConnectionStatus;

    if (connectionStatus === ServerConnectionState.Unauthorized) {
      return;
    }

    const connected =
      connectionStatus === ServerConnectionState.Connected || connectionStatus === ServerConnectionState.AwaitingPasswordReset;

    // the number of seconds to try to refresh the token before it *actually* expires
    const timeout = accessTokenExpiration && connected ? accessTokenExpiration.getTime() - Date.now() - 30 * 1000 : 5 * 1000;

    this._refreshScheduleTimeout = setTimeout(async () => {
      const result = await this.performTokenRefresh();
      this.setServerConnectionStatus(result.state, result.reason);

      if (this.serverConnectionStatus === ServerConnectionState.Unauthorized) {
        return;
      }

      this.scheduleRefresh();
    }, timeout);
  }

  private cancelScheduledRefresh(): void {
    clearTimeout(this._refreshScheduleTimeout);
  }

  private handleAuthError(err: any): ServerConnectionState {
    if (err instanceof ApiException || err instanceof ProblemDetails) {
      if (err.status === 401 || err.status === 403) {
        this._toastService.error('Failed to refresh token', ServerConnectionState.Unauthorized);
        return ServerConnectionState.Unauthorized;
      } else {
        this._toastService.logServerError(err, 'Failed to refresh token');
        return ServerConnectionState.Disconnected;
      }
    }

    this._toastService.logServerError(err, 'Failed to refresh token');
    return ServerConnectionState.Disconnected;
  }
}
