import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {firstValueFrom, of, Subject} from 'rxjs';
import {FormGroup} from '@angular/forms';
import {FileExplorerFolderResponse, TranscodeState} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {FileExplorerFolder} from '../../main-content/file-explorer/models/file-explorer-folder';
import {FileExplorerFolderNode} from '../../main-content/file-explorer/models/file-explorer-folder-node';
import {FileExplorerNodeType} from '../../main-content/file-explorer/enums/file-explorer-node-type';
import {FileMetadata} from '../../main-content/file-explorer/models/file-metadata';
import {FolderSort} from '../../main-content/file-explorer/models/folder-sort';
import {MediaInfo} from '../../main-content/file-explorer/models/media-info';
import {NodePath, NodePathHeader} from '../../main-content/file-explorer/models/node-path';
import {TracklistForm} from '../tracklist/models/tracklist-form.interface';
import {ApiRequestOptions, ApiResult, NodeApiService} from '../api.service';
import {FileExplorerNodeConverterService} from '../converters/file-explorer-node-converter.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';
import {LoadingRepositoryService} from '../repositories/loading-repository.service';
import {PlaybackDeviceRepositoryService} from '../repositories/playback-device-repository.service';
import {FolderSignalrClientService} from '../signalr/folder-signalr-client.service';
import {MediaInfoRemovedEvent, MediaInfoUpdatedEvent} from '../signalr/models/media-info-event';
import {NodeCacheService} from './node-cache.service';

describe('NodeCacheService', () => {
  const folderPath = new NodePathHeader('/media', 'mixes');
  const folderNode = new FileExplorerFolderNode(
    new NodePath('/media', 'mixes', 'mixes', '/media/mixes', '', new NodePathHeader('/media', ''), false, true),
    FileExplorerNodeType.Folder,
    true,
    new Date(0),
    false,
    true,
    null
  );
  const filePath = (name: string) => new NodePath('/media', `mixes/${name}`, name, `/media/mixes/${name}`, 'mp3', folderPath, false, false);
  const mediaInfo = new MediaInfo('01:00:00', 320, new FormGroup({}) as unknown as FormGroup<TracklistForm>);

  let connected$: Subject<void>;
  let mediaInfoUpdated$: Subject<MediaInfoUpdatedEvent>;
  let mediaInfoRemoved$: Subject<MediaInfoRemovedEvent>;
  let loading: LoadingRepositoryService;
  let nodeApi: {request: Mock};
  // What the server answers for the folder: media info per file name
  let serverMediaInfo: {[fileName: string]: MediaInfo | null};
  let service: NodeCacheService;

  const serverFolder = () =>
    new FileExplorerFolder(
      folderNode,
      Object.entries(serverMediaInfo).map(
        ([name, info]) =>
          new FileExplorerFileNode(
            filePath(name),
            FileExplorerNodeType.File,
            true,
            new Date(0),
            new FileMetadata('audio/mpeg', true, info, TranscodeState.None),
            true,
            true,
            folderNode
          )
      ),
      FolderSort.Default
    );
  const respond = () => new ApiResult(undefined, new FileExplorerFolderResponse());
  const flushPromises = async () => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
  };
  const cachedMediaInfo = async (name: string) => {
    const folder = await firstValueFrom(service.getFolder$(of(folderPath)));
    const file = folder.children.find(c => c.path.fileName === name) as FileExplorerFileNode | undefined;
    return file?.metadata.mediaInfo;
  };
  const updated = (name: string): MediaInfoUpdatedEvent => ({mediaInfo: [{nodePath: filePath(name), info: mediaInfo}]});

  beforeEach(() => {
    connected$ = new Subject();
    mediaInfoUpdated$ = new Subject();
    mediaInfoRemoved$ = new Subject();
    loading = new LoadingRepositoryService();
    serverMediaInfo = {'a.mp3': null};
    // Mirrors ApiService.request: the key is loading until the response arrives, unless triggerLoading is false
    nodeApi = {
      request: vi.fn(async (key: string, _call: unknown, _message: unknown, options: ApiRequestOptions = {}) => {
        const triggerLoading = options.triggerLoading ?? true;
        if (triggerLoading) loading.startLoading(key);
        const result = respond();
        if (triggerLoading) loading.stopLoading(key);
        return result;
      })
    };

    service = new NodeCacheService(
      {fromFileExplorerFolder: vi.fn(() => serverFolder())} as unknown as FileExplorerNodeConverterService,
      {
        folderRefreshed$: () => new Subject(),
        folderSorted$: () => new Subject(),
        nodeUpdated$: () => new Subject(),
        nodeDeleted$: () => new Subject(),
        mediaInfoUpdated$: () => mediaInfoUpdated$,
        mediaInfoRemoved$: () => mediaInfoRemoved$,
        connected$: () => connected$
      } as unknown as FolderSignalrClientService,
      loading,
      nodeApi as unknown as NodeApiService,
      {} as NodePathConverterService,
      {requestPlaybackDevice$: new Subject(), requestPlaybackDevice: null} as unknown as PlaybackDeviceRepositoryService
    );
  });

  // A request whose response the test releases, to send events while it is in flight
  const holdNextResponse = () => {
    let release!: () => void;
    nodeApi.request.mockImplementationOnce(async (key: string, _call: unknown, _message: unknown, options: ApiRequestOptions = {}) => {
      const triggerLoading = options.triggerLoading ?? true;
      if (triggerLoading) loading.startLoading(key);
      await new Promise<void>(resolve => (release = resolve));
      const result = respond();
      if (triggerLoading) loading.stopLoading(key);
      return result;
    });
    return () => release();
  };

  it('connected_FolderCached_RefetchesItWithTheMediaInfoReadSinceTheRestart', async () => {
    // Arrange
    // After a server restart the folder is answered before its tags are read, and the MediaInfoUpdated for it
    // is sent while SignalR is reconnecting, so the cached folder has to be requested again.
    await service.loadDirectory(folderPath);
    serverMediaInfo = {'a.mp3': mediaInfo};

    // Act
    connected$.next();
    await flushPromises();

    // Assert
    expect(nodeApi.request).toHaveBeenCalledTimes(2);
    expect(await cachedMediaInfo('a.mp3')).toEqual(mediaInfo);
  });

  it('connected_FolderCached_RefetchDoesNotSetTheGlobalLoadingState', async () => {
    // Arrange
    // Right after login SignalR connects and the cached folders are requested again. Clicks on a folder are
    // ignored while anything is loading, so a background refetch must not set the global loading state.
    await service.loadDirectory(folderPath);
    const release = holdNextResponse();

    // Act
    connected$.next();
    await flushPromises();

    // Assert
    expect(nodeApi.request).toHaveBeenCalledTimes(2);
    expect(loading.status.loading).toBe(false);
    release();
    await flushPromises();
  });

  it('connected_NothingCached_DoesNotRequestAnything', async () => {
    // Act
    connected$.next();
    connected$.next();
    await flushPromises();

    // Assert
    expect(nodeApi.request).not.toHaveBeenCalled();
  });

  it('mediaInfoUpdated_FolderNotCachedYet_AppliedWhenTheFolderIsLoaded', async () => {
    // Arrange
    mediaInfoUpdated$.next(updated('a.mp3'));

    // Act
    await service.loadDirectory(folderPath);

    // Assert
    expect(await cachedMediaInfo('a.mp3')).toEqual(mediaInfo);
  });

  it('mediaInfoUpdated_WhileTheFolderRequestIsInFlight_AppliedToTheResponse', async () => {
    // Arrange
    const release = holdNextResponse();
    const load = service.loadDirectory(folderPath);
    mediaInfoUpdated$.next(updated('a.mp3'));

    // Act
    release();
    await load;

    // Assert
    expect(await cachedMediaInfo('a.mp3')).toEqual(mediaInfo);
  });

  it('mediaInfoUpdated_WhileACachedFolderIsRefetched_NotOverwrittenByTheResponse', async () => {
    // Arrange
    await service.loadDirectory(folderPath);
    const release = holdNextResponse();
    connected$.next();
    mediaInfoUpdated$.next(updated('a.mp3'));

    // Act
    release();
    await flushPromises();

    // Assert
    expect(await cachedMediaInfo('a.mp3')).toEqual(mediaInfo);
  });

  it('mediaInfoRemoved_WhileTheFolderRequestIsInFlight_AppliedToTheResponse', async () => {
    // Arrange
    serverMediaInfo = {'a.mp3': mediaInfo};
    const release = holdNextResponse();
    const load = service.loadDirectory(folderPath);
    mediaInfoRemoved$.next({nodePaths: [filePath('a.mp3')]});

    // Act
    release();
    await load;

    // Assert
    expect(await cachedMediaInfo('a.mp3')).toBeNull();
  });

  it('mediaInfoUpdated_AppliedToTheFirstResponse_NotToTheRefetchAfterReconnect', async () => {
    // Arrange
    mediaInfoUpdated$.next(updated('a.mp3'));
    await service.loadDirectory(folderPath);

    // Act
    connected$.next();
    await flushPromises();

    // Assert
    expect(await cachedMediaInfo('a.mp3')).toBeNull();
  });

  it('mediaInfoUpdated_FolderNeverLoadedBeforeReconnect_DroppedOnReconnect', async () => {
    // Arrange
    // What the server answers after a reconnect is newer than what was held from before it.
    mediaInfoUpdated$.next(updated('a.mp3'));
    connected$.next();

    // Act
    await service.loadDirectory(folderPath);

    // Assert
    expect(await cachedMediaInfo('a.mp3')).toBeNull();
  });

  describe('loadDirectory loading state', () => {
    let release: (() => void) | undefined;

    beforeEach(() => {
      // Hold the response so the request stays in flight
      nodeApi.request.mockImplementation(async (key: string, _call: unknown, _message: unknown, options: ApiRequestOptions = {}) => {
        const triggerLoading = options.triggerLoading ?? true;
        if (triggerLoading) loading.startLoading(key);
        await new Promise<void>(resolve => (release = resolve));
        if (triggerLoading) loading.stopLoading(key);
        return respond();
      });
    });

    it('loadDirectory_Background_LeavesGlobalLoadingStateFalseWhileInFlight', async () => {
      // Act
      // e.g. the folders of the queue, preloaded when the queue arrives on login
      void service.loadDirectory(folderPath, true);
      await flushPromises();

      // Assert
      expect(nodeApi.request).toHaveBeenCalledTimes(1);
      expect(loading.status.loading).toBe(false);
      release?.();
    });

    it('loadDirectory_Background_SecondCallWhileInFlightIsNotSentAgain', async () => {
      // Arrange
      void service.loadDirectory(folderPath, true);
      await flushPromises();

      // Act
      void service.loadDirectory(folderPath, true);
      await flushPromises();

      // Assert
      expect(nodeApi.request).toHaveBeenCalledTimes(1);
      release?.();
    });

    it('loadDirectory_Default_SetsGlobalLoadingStateWhileInFlight', async () => {
      // Act
      void service.loadDirectory(folderPath);
      await flushPromises();

      // Assert
      expect(loading.status.loading).toBe(true);
      release?.();
    });
  });
});
