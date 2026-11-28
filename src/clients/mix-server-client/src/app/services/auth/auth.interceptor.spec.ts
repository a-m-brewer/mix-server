import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient, HttpErrorResponse, provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting, TestRequest } from "@angular/common/http/testing";
import { Router } from "@angular/router";
import { firstValueFrom, Subject } from "rxjs";
import { RefreshUserResponse, UserClient } from "../../generated-clients/mix-server-clients";
import { UserApiService } from "../api.service";
import { LoadingRepositoryService } from "../repositories/loading-repository.service";
import { RoleRepositoryService } from "../repositories/role-repository.service";
import { ToastService } from "../toasts/toast-service";
import { createJwt } from "../../testing/jwt";
import { AuthInterceptor } from "./auth.interceptor";
import { AuthenticationService } from "./authentication.service";
import { ServerConnectionState } from "./enums/ServerConnectionState";
import { ServerConnectionStateEvent } from "./models/server-connection-state-event";

describe('AuthInterceptor', () => {
  let auth: { accessToken: { value: string } | null, performTokenRefreshAndScheduleRefresh: Mock };
  let http: HttpClient;
  let httpTesting: HttpTestingController;

  // The interceptor resolves the request asynchronously, so let it reach the backend first.
  const settle = () => new Promise(resolve => setTimeout(resolve));
  const expectRequest = async (url: string) => {
    await settle();
    return httpTesting.expectOne(url);
  };
  const unauthorized = (request: TestRequest) => request.flush('', { status: 401, statusText: 'Unauthorized' });
  const refreshesTo = (state: ServerConnectionState, token?: string) =>
    auth.performTokenRefreshAndScheduleRefresh.mockImplementation(async () => {
      if (token) {
        auth.accessToken = { value: token };
      }
      return new ServerConnectionStateEvent(state, 'test');
    });

  const configure = (authenticationService: unknown) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthenticationService, useValue: authenticationService },
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    });

    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
  };

  beforeEach(() => {
    auth = { accessToken: null, performTokenRefreshAndScheduleRefresh: vi.fn() };
    configure(auth);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('intercept_AccessTokenPresent_AddsBearerHeader', async () => {
    // Arrange
    auth.accessToken = { value: 'token-1' };

    // Act
    const response = firstValueFrom(http.get('/api/queue'));
    const request = await expectRequest('/api/queue');
    request.flush({ ok: true });

    // Assert
    expect(request.request.headers.get('Authorization')).toBe('Bearer token-1');
    expect(await response).toEqual({ ok: true });
  });

  it('intercept_NoAccessToken_SendsNoAuthorizationHeader', async () => {
    // Act
    const response = firstValueFrom(http.get('/api/user/login'));
    const request = await expectRequest('/api/user/login');
    request.flush({});
    await response;

    // Assert
    expect(request.request.headers.has('Authorization')).toBe(false);
  });

  it('intercept_TokenChangesBetweenRequests_UsesCurrentToken', async () => {
    // Arrange
    auth.accessToken = { value: 'old' };
    const first = firstValueFrom(http.get('/api/a'));
    const firstRequest = await expectRequest('/api/a');
    firstRequest.flush({});
    await first;
    auth.accessToken = { value: 'new' };

    // Act
    const second = firstValueFrom(http.get('/api/b'));
    const secondRequest = await expectRequest('/api/b');
    secondRequest.flush({});
    await second;

    // Assert
    expect(secondRequest.request.headers.get('Authorization')).toBe('Bearer new');
  });

  it('intercept_UnauthorizedThenRefreshed_RefreshesOnceAndRetriesWithNewToken', async () => {
    // Arrange
    auth.accessToken = { value: 'expired' };
    refreshesTo(ServerConnectionState.Connected, 'fresh');

    // Act
    const response = firstValueFrom(http.get('/api/queue'));
    unauthorized(await expectRequest('/api/queue'));
    const retry = await expectRequest('/api/queue');
    retry.flush({ ok: true });

    // Assert
    expect(await response).toEqual({ ok: true });
    expect(auth.performTokenRefreshAndScheduleRefresh).toHaveBeenCalledTimes(1);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer fresh');
  });

  it('intercept_RefreshFails_PassesErrorToCallerWithoutRetry', async () => {
    // Arrange
    auth.accessToken = { value: 'expired' };
    refreshesTo(ServerConnectionState.Unauthorized);

    // Act
    const response = firstValueFrom(http.get('/api/queue'));
    unauthorized(await expectRequest('/api/queue'));
    const error = await response.catch(e => e);

    // Assert
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect((error as HttpErrorResponse).status).toBe(401);
    expect(auth.performTokenRefreshAndScheduleRefresh).toHaveBeenCalledTimes(1);
    httpTesting.expectNone('/api/queue');
  });

  it('intercept_RetryAlsoUnauthorized_PassesErrorWithoutAnotherRefreshOrRetry', async () => {
    // Arrange
    auth.accessToken = { value: 'expired' };
    refreshesTo(ServerConnectionState.Connected, 'fresh');

    // Act
    const response = firstValueFrom(http.get('/api/queue'));
    unauthorized(await expectRequest('/api/queue'));
    unauthorized(await expectRequest('/api/queue'));
    const error = await response.catch(e => e);
    await settle();

    // Assert
    expect((error as HttpErrorResponse).status).toBe(401);
    expect(auth.performTokenRefreshAndScheduleRefresh).toHaveBeenCalledTimes(1);
    httpTesting.expectNone('/api/queue');
  });

  it.each(['/api/user/login', '/api/user/refresh', 'http://localhost:5225/api/user/refresh'])(
    'intercept_UnauthorizedFromAuthEndpoint_%s_IsNotRefreshed', async (url) => {
      // Arrange
      auth.accessToken = { value: 'expired' };
      refreshesTo(ServerConnectionState.Connected, 'fresh');

      // Act
      const response = firstValueFrom(http.post(url, {}));
      unauthorized(await expectRequest(url));
      const error = await response.catch(e => e);

      // Assert
      expect((error as HttpErrorResponse).status).toBe(401);
      expect(auth.performTokenRefreshAndScheduleRefresh).not.toHaveBeenCalled();
    });

  it.each([403, 500])('intercept_NonUnauthorizedError_%s_PassesErrorWithoutRefresh', async (status) => {
    // Arrange
    auth.accessToken = { value: 'token-1' };

    // Act
    const response = firstValueFrom(http.get('/api/queue'));
    (await expectRequest('/api/queue')).flush('', { status, statusText: 'Error' });
    const error = await response.catch(e => e);

    // Assert
    expect((error as HttpErrorResponse).status).toBe(status);
    expect(auth.performTokenRefreshAndScheduleRefresh).not.toHaveBeenCalled();
  });

  it('intercept_UnauthorizedWithoutToken_PassesErrorWithoutRefresh', async () => {
    // Act
    const response = firstValueFrom(http.get('/api/queue'));
    const request = await expectRequest('/api/queue');
    unauthorized(request);
    const error = await response.catch(e => e);

    // Assert
    expect((error as HttpErrorResponse).status).toBe(401);
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(auth.performTokenRefreshAndScheduleRefresh).not.toHaveBeenCalled();
  });

  it('intercept_ParallelUnauthorized_ShareOneRefreshAndEachRetriesOnce', async () => {
    // Arrange: the real AuthenticationService, with only its UserClient faked.
    const freshToken = createJwt(new Date(Date.now() + 10 * 60 * 1000));
    const pendingRefresh = new Subject<RefreshUserResponse>();
    const userClient = { refresh: vi.fn().mockReturnValue(pendingRefresh) };
    const toast = { error: vi.fn(), logServerError: vi.fn() } as unknown as ToastService;
    const loading = { startLoading: vi.fn(), stopLoading: vi.fn() } as unknown as LoadingRepositoryService;
    const service = new AuthenticationService(
      new RoleRepositoryService(),
      { navigate: vi.fn().mockResolvedValue(true) } as unknown as Router,
      toast,
      new UserApiService(userClient as unknown as UserClient, toast, loading));
    localStorage.setItem('accessToken', createJwt(new Date(Date.now() + 60 * 1000)));
    localStorage.setItem('refreshToken', 'refresh-1');
    localStorage.setItem('deviceId', 'device-1');
    configure(service);
    const urls = ['/api/a', '/api/b', '/api/c'];

    // Act
    const responses = urls.map(url => firstValueFrom(http.get(url)));
    for (const url of urls) {
      unauthorized(await expectRequest(url));
    }
    await settle();
    pendingRefresh.next(new RefreshUserResponse({
      accessToken: freshToken, refreshToken: 'refresh-2', deviceId: 'device-1', roles: [], passwordResetRequired: false
    }));
    pendingRefresh.complete();
    const retries = [];
    for (const url of urls) {
      const retry = await expectRequest(url);
      retry.flush({ url });
      retries.push(retry);
    }

    // Assert
    expect(await Promise.all(responses)).toEqual(urls.map(url => ({ url })));
    expect(userClient.refresh).toHaveBeenCalledTimes(1);
    retries.forEach(r => expect(r.request.headers.get('Authorization')).toBe(`Bearer ${freshToken}`));
    service.logout();
    localStorage.clear();
  });
});
