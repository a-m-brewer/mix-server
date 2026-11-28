import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient, HttpErrorResponse, provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { firstValueFrom } from "rxjs";
import { AuthInterceptor } from "./auth.interceptor";
import { AuthenticationService } from "./authentication.service";

describe('AuthInterceptor', () => {
  let auth: { accessToken: { value: string } | null };
  let http: HttpClient;
  let httpTesting: HttpTestingController;

  // The interceptor resolves the request asynchronously, so let it reach the backend first.
  const expectRequest = async (url: string) => {
    await new Promise(resolve => setTimeout(resolve));
    return httpTesting.expectOne(url);
  };

  beforeEach(() => {
    auth = { accessToken: null };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthenticationService, useValue: auth },
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    });

    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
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

  it('intercept_Unauthorized_PassesErrorToCaller', async () => {
    // Arrange
    auth.accessToken = { value: 'expired' };

    // Act
    const response = firstValueFrom(http.get('/api/queue'));
    const request = await expectRequest('/api/queue');
    request.flush('', { status: 401, statusText: 'Unauthorized' });

    // Assert
    const error = await response.catch(e => e);
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect((error as HttpErrorResponse).status).toBe(401);
  });
});
