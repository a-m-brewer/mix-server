import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Subject} from 'rxjs';
import {ApiRequestOptions, ApiResult, NodeApiService} from '../../services/api.service';
import {AudioPlayerStateService} from '../../services/audio-player/audio-player-state.service';
import {FileExplorerNodeConverterService} from '../../services/converters/file-explorer-node-converter.service';
import {FileExplorerNodeRepositoryService} from '../../services/repositories/file-explorer-node-repository.service';
import {LoadingRepositoryService} from '../../services/repositories/loading-repository.service';
import {PlaybackDeviceRepositoryService} from '../../services/repositories/playback-device-repository.service';
import {RoleRepositoryService} from '../../services/repositories/role-repository.service';
import {SessionService} from '../../services/sessions/session.service';
import {FolderSignalrClientService} from '../../services/signalr/folder-signalr-client.service';
import {FileExplorerComponent} from './file-explorer.component';
import {FileExplorerFolderNode} from './models/file-explorer-folder-node';
import {FolderSort} from './models/folder-sort';
import {NodePathHeader} from './models/node-path';

describe('FileExplorerComponent', () => {
  const folderPath = new NodePathHeader('/media', 'mixes');
  const otherFolderPath = new NodePathHeader('/media', 'singles');

  let currentFolderPath$: Subject<NodePathHeader | null>;
  let folderRefreshed$: Subject<{node: FileExplorerFolderNode}>;
  let loading: LoadingRepositoryService;
  let releases: (() => void)[];
  let nodeApi: {request: ReturnType<typeof vi.fn>};
  let component: FileExplorerComponent;

  const flushPromises = () => new Promise<void>(resolve => setTimeout(resolve));

  beforeEach(() => {
    currentFolderPath$ = new Subject();
    folderRefreshed$ = new Subject();
    loading = new LoadingRepositoryService();
    releases = [];
    // Mirrors ApiService.request: the key is loading until the response arrives, unless triggerLoading is false.
    // Every response is held until the test releases it.
    nodeApi = {
      request: vi.fn(async (key: string, _call: unknown, _message: unknown, options: ApiRequestOptions = {}) => {
        const triggerLoading = options.triggerLoading ?? true;
        if (triggerLoading) loading.startLoading(key);
        await new Promise<void>(resolve => releases.push(resolve));
        if (triggerLoading) loading.stopLoading(key);
        return new ApiResult(undefined, {totalCount: 0});
      })
    };
    const never = () => new Subject();

    component = new FileExplorerComponent(
      {state$: new Subject()} as unknown as AudioPlayerStateService,
      {
        fromFileExplorerFolder: () => ({children: [], node: FileExplorerFolderNode.Default, sort: FolderSort.Default})
      } as unknown as FileExplorerNodeConverterService,
      {
        nodeUpdated$: never,
        nodeDeleted$: never,
        folderSorted$: never,
        folderRefreshed$: () => folderRefreshed$,
        mediaInfoUpdated$: never,
        mediaInfoRemoved$: never
      } as unknown as FolderSignalrClientService,
      loading,
      nodeApi as unknown as NodeApiService,
      {currentFolderPath$} as unknown as FileExplorerNodeRepositoryService,
      {requestPlaybackDevice$: new Subject()} as unknown as PlaybackDeviceRepositoryService,
      {inRole$: () => new Subject()} as unknown as RoleRepositoryService,
      {} as SessionService
    );
    component.ngOnInit();
  });

  afterEach(() => {
    component.ngOnDestroy();
  });

  const releaseAll = async () => {
    releases.splice(0).forEach(release => release());
    await flushPromises();
  };

  it('currentFolderPath_NewFolder_SetsTheGlobalLoadingStateUntilItIsLoaded', async () => {
    // Act
    currentFolderPath$.next(folderPath);
    await flushPromises();

    // Assert
    expect(nodeApi.request).toHaveBeenCalledTimes(1);
    expect(loading.status.loading).toBe(true);
    await releaseAll();
    expect(loading.status.loading).toBe(false);
  });

  it('currentFolderPath_SameFolderAgain_ReloadsWithoutTheGlobalLoadingState', async () => {
    // Arrange
    // Right after login the SignalR connection opens and the shown folder is requested again. Clicks on a row are
    // ignored while anything is loading, so this background reload must not set the global loading state.
    currentFolderPath$.next(folderPath);
    await releaseAll();

    // Act
    currentFolderPath$.next(new NodePathHeader(folderPath.rootPath, folderPath.relativePath));
    await flushPromises();

    // Assert
    expect(nodeApi.request).toHaveBeenCalledTimes(2);
    expect(loading.status.loading).toBe(false);
    await releaseAll();
  });

  it('currentFolderPath_OtherFolder_SetsTheGlobalLoadingState', async () => {
    // Arrange
    currentFolderPath$.next(folderPath);
    await releaseAll();

    // Act
    currentFolderPath$.next(otherFolderPath);
    await flushPromises();

    // Assert
    expect(loading.status.loading).toBe(true);
    await releaseAll();
  });

  it('folderRefreshed_CurrentFolder_ReloadsWithoutTheGlobalLoadingState', async () => {
    // Arrange
    currentFolderPath$.next(folderPath);
    await releaseAll();

    // Act
    folderRefreshed$.next({node: FileExplorerFolderNode.Default});
    await flushPromises();

    // Assert
    expect(nodeApi.request).toHaveBeenCalledTimes(2);
    expect(loading.status.loading).toBe(false);
    await releaseAll();
  });
});
