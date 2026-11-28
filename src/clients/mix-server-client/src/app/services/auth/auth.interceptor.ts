import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from "@angular/common/http";
import {Injectable} from "@angular/core";
import {from, lastValueFrom, Observable} from "rxjs";
import {AuthenticationService} from "./authentication.service";
import {ServerConnectionState} from "./enums/ServerConnectionState";

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  constructor(private _authenticationService: AuthenticationService) {
  }

  public intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    return from(this.handle(request, next));
  }

  private async handle(req: HttpRequest<any>, next: HttpHandler): Promise<HttpEvent<any>> {
    const accessToken = this._authenticationService.accessToken?.value;

    try {
      return await lastValueFrom(next.handle(this.withAccessToken(req, accessToken)));
    } catch (err) {
      if (!accessToken || !(err instanceof HttpErrorResponse) || err.status !== 401 || this.isAuthRequest(req)) {
        throw err;
      }

      // Shared with any other request that got a 401 meanwhile; on failure it sets the Unauthorized state.
      const refresh = await this._authenticationService.performTokenRefreshAndScheduleRefresh();
      const refreshedToken = this._authenticationService.accessToken?.value;
      const refreshed = refresh.state === ServerConnectionState.Connected ||
        refresh.state === ServerConnectionState.AwaitingPasswordReset;

      if (!refreshed || !refreshedToken) {
        throw err;
      }

      // Retried once: a second 401 goes back to the caller.
      return await lastValueFrom(next.handle(this.withAccessToken(req, refreshedToken)));
    }
  }

  private withAccessToken(req: HttpRequest<any>, accessToken: string | undefined): HttpRequest<any> {
    return accessToken
      ? req.clone({ setHeaders: { Authorization: `Bearer ${accessToken}` } })
      : req;
  }

  private isAuthRequest(req: HttpRequest<any>): boolean {
    return /\/api\/user\/(login|refresh)$/i.test(req.url.split('?')[0]);
  }
}
