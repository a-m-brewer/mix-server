import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {BehaviorSubject, NEVER, Subject} from 'rxjs';
import {
  DeviceClient,
  NodePathRequestDto,
  QueueClient,
  QueueSnapshotDto,
  Role,
  SessionClient,
  UserClient
} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {NodePath, NodePathHeader} from '../../main-content/file-explorer/models/node-path';
import {DeviceApiService, QueueApiService, SessionApiService, UserApiService} from '../api.service';
import {AuthenticationService} from '../auth/authentication.service';
import {ServerConnectionState} from '../auth/enums/ServerConnectionState';
import {DeviceConverterService} from '../converters/device-converter.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';
import {PlaybackSessionConverterService} from '../converters/playback-session-converter.service';
import {QueueConverterService} from '../converters/queue-converter.service';
import {UserConverterService} from '../converters/user-converter.service';
import {NodeCacheService} from '../nodes/node-cache.service';
import {DevicesSignalrClientService} from '../signalr/devices-signalr-client.service';
import {QueueSignalrClientService} from '../signalr/queue-signalr-client.service';
import {UserSignalrClientService} from '../signalr/user-signalr-client.service';
import {ToastService} from '../toasts/toast-service';
import {DeviceRepositoryService} from './device-repository.service';
import {HistoryRepositoryService} from './history-repository.service';
import {LoadingRepositoryService} from './loading-repository.service';
import {Queue} from './models/queue';
import {QueueItem} from './models/queue-item';
import {QueueEditFormRepositoryService} from './queue-edit-form-repository.service';
import {QueueRepositoryService} from './queue-repository.service';
import {RoleRepositoryService} from './role-repository.service';
import {UserRepositoryService} from './user-repository.service';

// Requests fired automatically when the user logs in (or SignalR connects) run while the user may already be
// clicking: rows, folder navigation and the player controls ignore input while the app-wide loading state is set,
// so these must run in the background. They go through the real ApiService and LoadingRepositoryService; the
// generated clients never answer, so every request stays in flight while the test looks at the loading state.
describe('requests fired on login', () => {
  let loading: LoadingRepositoryService;
  let toast: ToastService;

  const flushPromises = async () => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
  };

  beforeEach(() => {
    loading = new LoadingRepositoryService();
    toast = {logServerError: vi.fn()} as unknown as ToastService;
  });

  describe('QueueRepositoryService', () => {
    let connected$: Subject<boolean>;
    let signalRQueue$: Subject<Queue>;
    let queueClient: Record<'queue' | 'addToQueue', Mock>;
    let nodeCache: {loadDirectory: Mock};
    let service: QueueRepositoryService;

    beforeEach(() => {
      connected$ = new Subject();
      signalRQueue$ = new Subject();
      queueClient = {queue: vi.fn(() => NEVER), addToQueue: vi.fn(() => NEVER)};
      nodeCache = {loadDirectory: vi.fn().mockResolvedValue(undefined)};

      service = new QueueRepositoryService(
        {connected$} as unknown as AuthenticationService,
        nodeCache as unknown as NodeCacheService,
        {
          toRequestDto: vi.fn(() => new NodePathRequestDto({rootPath: 'root', relativePath: 'a.mp3'}))
        } as unknown as NodePathConverterService,
        {fromDto: vi.fn((_: QueueSnapshotDto) => new Queue(null, null, null, []))} as unknown as QueueConverterService,
        {queue$: () => signalRQueue$} as unknown as QueueSignalrClientService,
        new QueueApiService(queueClient as unknown as QueueClient, toast, loading),
        new QueueEditFormRepositoryService()
      );
    });

    it('connected_GetQueueInFlight_LeavesGlobalLoadingStateFalse', async () => {
      // Act
      connected$.next(true);
      await flushPromises();

      // Assert
      expect(queueClient.queue).toHaveBeenCalledTimes(1);
      expect(loading.status.loading).toBe(false);
    });

    it('fetchRange_InFlight_LeavesGlobalLoadingStateFalse', async () => {
      // Act
      // The queue page fetches its first page on connect, again whenever the queue changes, and further pages on scroll
      void service.fetchRange(0, 50);
      await flushPromises();

      // Assert
      expect(queueClient.queue).toHaveBeenCalledWith(0, 50);
      expect(loading.status.loading).toBe(false);
    });

    it('queueUpdated_PreloadsItemFoldersInTheBackground', () => {
      // Arrange
      const folder = new NodePathHeader('root', 'x');
      const item = {id: 'a', file: {parent: {path: folder}}} as unknown as QueueItem;

      // Act
      signalRQueue$.next(new Queue('a', null, null, [item]));

      // Assert
      expect(nodeCache.loadDirectory).toHaveBeenCalledWith(folder, true);
    });

    it('addToQueue_UserAction_SetsGlobalLoadingStateWhileInFlight', async () => {
      // Arrange
      const file = {path: new NodePath('root', 'a.mp3', 'a.mp3', 'root/a.mp3', 'mp3', new NodePathHeader('root', ''), false, false)};

      // Act
      service.addToQueue(file as unknown as FileExplorerFileNode);
      await flushPromises();

      // Assert
      expect(queueClient.addToQueue).toHaveBeenCalledTimes(1);
      expect(loading.status.loading).toBe(true);
    });
  });

  describe('DeviceRepositoryService', () => {
    let connected$: Subject<boolean>;
    let deviceClient: Record<'devices' | 'deleteDevice', Mock>;
    let service: DeviceRepositoryService;

    beforeEach(() => {
      connected$ = new Subject();
      deviceClient = {devices: vi.fn(() => NEVER), deleteDevice: vi.fn(() => NEVER)};

      service = new DeviceRepositoryService(
        {connected$} as unknown as AuthenticationService,
        {fromDtoList: vi.fn(() => [])} as unknown as DeviceConverterService,
        new DeviceApiService(deviceClient as unknown as DeviceClient, toast, loading),
        {
          deviceUpdated$: new Subject(),
          deviceStateUpdated$: new Subject(),
          deviceDeleted$: new Subject()
        } as unknown as DevicesSignalrClientService
      );
    });

    it('connected_GetDevicesInFlight_LeavesGlobalLoadingStateFalse', async () => {
      // Act
      connected$.next(true);
      await flushPromises();

      // Assert
      expect(deviceClient.devices).toHaveBeenCalledTimes(1);
      expect(loading.status.loading).toBe(false);
    });

    it('delete_UserAction_SetsGlobalLoadingStateWhileInFlight', async () => {
      // Act
      service.delete({id: 'device-1', displayName: 'Phone'} as never);
      await flushPromises();

      // Assert
      expect(deviceClient.deleteDevice).toHaveBeenCalledTimes(1);
      expect(loading.status.loading).toBe(true);
    });
  });

  describe('UserRepositoryService', () => {
    let status$: BehaviorSubject<ServerConnectionState>;
    let userClient: Record<'getAll', Mock>;

    beforeEach(() => {
      status$ = new BehaviorSubject<ServerConnectionState>(ServerConnectionState.Disconnected);
      userClient = {getAll: vi.fn(() => NEVER)};

      new UserRepositoryService(
        {serverConnectionStatus$: status$} as unknown as AuthenticationService,
        {inRole$: (role: Role) => new BehaviorSubject(role === Role.Administrator)} as unknown as RoleRepositoryService,
        {} as UserConverterService,
        new UserApiService(userClient as unknown as UserClient, toast, loading),
        {userAdded$: new Subject(), userUpdated$: new Subject(), userDeleted$: new Subject()} as unknown as UserSignalrClientService
      );
    });

    it('connectedAsAdmin_GetAllUsersInFlight_LeavesGlobalLoadingStateFalse', async () => {
      // Act
      status$.next(ServerConnectionState.Connected);
      await flushPromises();

      // Assert
      expect(userClient.getAll).toHaveBeenCalledTimes(1);
      expect(loading.status.loading).toBe(false);
    });
  });

  describe('HistoryRepositoryService', () => {
    it('fetchRange_InFlight_LeavesGlobalLoadingStateFalse', async () => {
      // Arrange
      // The history page fetches its first page on connect and further pages on scroll
      const sessionClient = {history: vi.fn(() => NEVER)};
      const service = new HistoryRepositoryService(
        {} as PlaybackSessionConverterService,
        new SessionApiService(sessionClient as unknown as SessionClient, toast, loading)
      );

      // Act
      void service.fetchRange(0, 50);
      await flushPromises();

      // Assert
      expect(sessionClient.history).toHaveBeenCalledWith(0, 50);
      expect(loading.status.loading).toBe(false);
    });
  });
});
