import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivatedRoute, Router } from "@angular/router";
import { BehaviorSubject, Subject } from "rxjs";
import { AuthenticationService } from "../auth/authentication.service";
import { ServerConnectionState } from "../auth/enums/ServerConnectionState";
import { NodeCacheService } from "../nodes/node-cache.service";
import { MixServerSignalrConnectionServiceService } from "../signalr/mix-server-signalr-connection-service.service";
import { LoadingRepositoryService } from "./loading-repository.service";
import { FileExplorerNodeRepositoryService } from "./file-explorer-node-repository.service";
import { NodePathHeader } from "../../main-content/file-explorer/models/node-path";

describe('FileExplorerNodeRepositoryService', () => {
  let serverConnectionStatus$: BehaviorSubject<ServerConnectionState>;
  let signalRConnected$: Subject<void>;
  let nodeCache: { loadDirectory: ReturnType<typeof vi.fn> };
  let service: FileExplorerNodeRepositoryService;

  beforeEach(() => {
    window.history.pushState({}, '', '/files');
    serverConnectionStatus$ = new BehaviorSubject<ServerConnectionState>(ServerConnectionState.Initializing);
    signalRConnected$ = new Subject<void>();
    nodeCache = { loadDirectory: vi.fn(async (path: NodePathHeader) => path) };

    service = new FileExplorerNodeRepositoryService(
      { serverConnectionStatus$ } as unknown as AuthenticationService,
      {} as LoadingRepositoryService,
      nodeCache as unknown as NodeCacheService,
      { snapshot: { queryParams: { root: '/media', dir: 'mixes' } } } as unknown as ActivatedRoute,
      { events: new Subject() } as unknown as Router,
      { connected$: signalRConnected$ } as unknown as MixServerSignalrConnectionServiceService);
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
    vi.restoreAllMocks();
  });

  it('signalRConnected_LoggedInOnFilesPage_ReloadsTheCurrentFolder', () => {
    // Arrange
    // The folder is requested as soon as the user is logged in, while the SignalR connection is still starting,
    // so a MediaInfoUpdated sent for it in between is never received: request it again once connected.
    const paths: (NodePathHeader | null)[] = [];
    service.currentFolderPath$.subscribe(p => paths.push(p));
    serverConnectionStatus$.next(ServerConnectionState.Connected);

    // Act
    signalRConnected$.next();

    // Assert
    expect(paths.filter(p => p?.key === '/media;mixes')).toHaveLength(2);
    expect(nodeCache.loadDirectory).toHaveBeenCalledTimes(2);
  });

  it('signalRConnected_NotLoggedIn_DoesNotLoadAFolder', () => {
    // Act
    signalRConnected$.next();

    // Assert
    expect(nodeCache.loadDirectory).not.toHaveBeenCalled();
  });
});
