import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from "@angular/router";
import { PageRoutes } from "../../page-routes.enum";
import { canActivate } from "./auth-guard";
import { AuthenticationService } from "./authentication.service";
import { ServerConnectionState } from "./enums/ServerConnectionState";

describe('canActivate', () => {
  let auth: { serverConnectionStatus: ServerConnectionState };
  let router: { navigate: Mock };

  const activate = () => TestBed.runInInjectionContext(() =>
    canActivate({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));

  beforeEach(() => {
    auth = { serverConnectionStatus: ServerConnectionState.Connected };
    router = { navigate: vi.fn().mockResolvedValue(true) };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthenticationService, useValue: auth },
        { provide: Router, useValue: router }
      ]
    });
  });

  it('canActivate_Unauthorized_RedirectsToLogin', async () => {
    // Arrange
    auth.serverConnectionStatus = ServerConnectionState.Unauthorized;

    // Act
    const result = await activate();

    // Assert
    expect(result).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.Login]);
  });

  it('canActivate_AwaitingPasswordReset_RedirectsToResetPassword', async () => {
    // Arrange
    auth.serverConnectionStatus = ServerConnectionState.AwaitingPasswordReset;

    // Act
    const result = await activate();

    // Assert
    expect(result).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith([PageRoutes.ResetPassword]);
  });

  it.each([ServerConnectionState.Connected, ServerConnectionState.Disconnected, ServerConnectionState.Initializing])(
    'canActivate_%s_Allows', async state => {
      // Arrange
      auth.serverConnectionStatus = state;

      // Act
      const result = await activate();

      // Assert
      expect(result).toBe(true);
      expect(router.navigate).not.toHaveBeenCalled();
    });
});
