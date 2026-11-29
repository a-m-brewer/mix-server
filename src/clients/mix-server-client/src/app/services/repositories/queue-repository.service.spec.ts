import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {firstValueFrom, Subject} from 'rxjs';
import {AddToQueueCommand, NodePathRequestDto, QueueSnapshotDto, RemoveFromQueueCommand} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {ApiResult, QueueApiService} from '../api.service';
import {AuthenticationService} from '../auth/authentication.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';
import {QueueConverterService} from '../converters/queue-converter.service';
import {NodeCacheService} from '../nodes/node-cache.service';
import {QueueSignalrClientService} from '../signalr/queue-signalr-client.service';
import {Queue} from './models/queue';
import {QueueItem} from './models/queue-item';
import {QueueEditFormRepositoryService} from './queue-edit-form-repository.service';
import {QueueRepositoryService} from './queue-repository.service';

describe('QueueRepositoryService', () => {
  let connected$: Subject<boolean>;
  let signalRQueue$: Subject<Queue>;
  let queueApi: {request: Mock};
  let queueClient: Record<'queue' | 'addToQueue' | 'removeFromQueue' | 'removeFromQueue2', Mock>;
  let converter: {fromDto: Mock};
  let nodeCache: {loadDirectory: Mock};
  let editForm: QueueEditFormRepositoryService;
  let service: QueueRepositoryService;

  const item = (id: string, folder = 'root/folder') => ({id, file: {parent: {path: folder}}}) as unknown as QueueItem;
  const queue = (position: string | null, ...ids: string[]) =>
    new Queue(
      position,
      null,
      null,
      ids.map(id => item(id))
    );
  const flushPromises = async () => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
  };

  beforeEach(() => {
    connected$ = new Subject();
    signalRQueue$ = new Subject();
    queueClient = {queue: vi.fn(), addToQueue: vi.fn(), removeFromQueue: vi.fn(), removeFromQueue2: vi.fn()};
    queueApi = {
      request: vi.fn(async (_key: unknown, call: (client: typeof queueClient) => unknown) => {
        call(queueClient);
        return new ApiResult(undefined, new QueueSnapshotDto({items: []}));
      })
    };
    converter = {fromDto: vi.fn(() => queue(null))};
    nodeCache = {loadDirectory: vi.fn().mockResolvedValue(undefined)};
    editForm = new QueueEditFormRepositoryService();

    service = new QueueRepositoryService(
      {connected$} as unknown as AuthenticationService,
      nodeCache as unknown as NodeCacheService,
      {toRequestDto: vi.fn(() => new NodePathRequestDto({rootPath: 'root', relativePath: 'a.mp3'}))} as unknown as NodePathConverterService,
      converter as unknown as QueueConverterService,
      {queue$: () => signalRQueue$} as unknown as QueueSignalrClientService,
      queueApi as unknown as QueueApiService,
      editForm
    );
  });

  it('connected_FetchesQueueAndTreats404AsEmpty', async () => {
    // Arrange
    const fetched = queue('b', 'a', 'b');
    converter.fromDto.mockReturnValue(fetched);

    // Act
    connected$.next(true);
    await flushPromises();

    // Assert
    expect(queueApi.request).toHaveBeenCalledWith('GetQueue', expect.any(Function), 'Failed to get queue', {
      validStatusCodes: [404],
      triggerLoading: false
    });
    expect(service.queue).toBe(fetched);
  });

  it('disconnected_DoesNotFetchQueue', () => {
    // Act
    connected$.next(false);

    // Assert
    expect(queueApi.request).not.toHaveBeenCalled();
  });

  it('signalRQueueUpdated_ReplacesQueueAndPreloadsFolders', () => {
    // Arrange
    const updated = new Queue('a', null, null, [item('a', 'root/x'), item('b', 'root/x'), item('c', 'root/y')]);

    // Act
    signalRQueue$.next(updated);

    // Assert
    expect(service.queue).toBe(updated);
    expect(nodeCache.loadDirectory.mock.calls).toEqual([
      ['root/x', true],
      ['root/y', true]
    ]);
  });

  it('setNextQueue_DestroysPreviousQueue', () => {
    // Arrange
    const unsubscribe$ = new Subject<void>();
    const destroyed = vi.fn();
    unsubscribe$.subscribe({complete: destroyed});
    service.setNextQueue(new Queue(null, null, null, [], unsubscribe$));

    // Act
    service.setNextQueue(queue(null));

    // Assert
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a', null, 'b'],
    ['b', 'a', 'c'],
    ['c', 'b', null],
    ['missing', null, null]
  ])('position %s_HasPrevious %s_AndNext %s', async (position, previous, next) => {
    // Arrange
    service.setNextQueue(queue(position, 'a', 'b', 'c'));

    // Act
    const current = await firstValueFrom(service.queuePosition$());
    const previousItem = await firstValueFrom(service.previousQueueItem$());
    const nextItem = await firstValueFrom(service.nextQueueItem$());

    // Assert
    expect(current?.id ?? null).toBe(position === 'missing' ? null : position);
    expect(previousItem?.id ?? null).toBe(previous);
    expect(nextItem?.id ?? null).toBe(next);
    expect(service.previousQueueItem?.id ?? null).toBe(previous);
    expect(service.nextQueueItem?.id ?? null).toBe(next);
  });

  it('addToQueue_SendsFilePathAndAppliesReturnedQueue', async () => {
    // Arrange
    const returned = queue('a', 'a');
    converter.fromDto.mockReturnValue(returned);

    // Act
    service.addToQueue({path: {key: 'root/a.mp3'}} as FileExplorerFileNode);
    await flushPromises();

    // Assert
    const command = queueClient.addToQueue.mock.calls[0][0] as AddToQueueCommand;
    expect(command.nodePath.relativePath).toBe('a.mp3');
    expect(queueApi.request.mock.calls[0][0]).toBe('root/a.mp3');
    expect(service.queue).toBe(returned);
  });

  it('removeFromQueue_NoItem_DoesNothing', () => {
    // Act
    service.removeFromQueue(null);

    // Assert
    expect(queueApi.request).not.toHaveBeenCalled();
  });

  it('removeFromQueue_Item_RemovesById', () => {
    // Act
    service.removeFromQueue(item('b'));

    // Assert
    expect(queueClient.removeFromQueue).toHaveBeenCalledWith('b');
  });

  it('removeRangeFromQueue_Empty_DoesNothing', () => {
    // Act
    service.removeRangeFromQueue([]);

    // Assert
    expect(queueApi.request).not.toHaveBeenCalled();
  });

  it('removeRangeFromQueue_Items_RemovesThemAndClearsSelection', async () => {
    // Arrange
    editForm.updateEditForm(f => (f.selectedItems = {a: true, b: true}));

    // Act
    service.removeRangeFromQueue(['a', 'b']);
    await flushPromises();

    // Assert
    const command = queueClient.removeFromQueue2.mock.calls[0][0] as RemoveFromQueueCommand;
    expect(command.queueItems).toEqual(['a', 'b']);
    expect(editForm.editForm.selectedItems).toEqual({});
  });

  it('fetchRange_ReturnsItemsAndServerTotal', async () => {
    // Arrange
    const ranged = queue(null, 'a', 'b');
    converter.fromDto.mockReturnValue(ranged);
    queueApi.request.mockImplementation(async (_key: unknown, call: (client: typeof queueClient) => unknown) => {
      call(queueClient);
      return new ApiResult(undefined, new QueueSnapshotDto({items: [], totalCount: 40}));
    });

    // Act
    const result = await service.fetchRange(10, 12);

    // Assert
    expect(queueClient.queue).toHaveBeenCalledWith(10, 12);
    expect(queueApi.request.mock.calls[0][0]).toBe('LoadQueueRange-10-12');
    expect(result).toEqual({items: ranged.items, totalCount: 40});
  });

  it('fetchRange_RequestFailed_ReturnsEmpty', async () => {
    // Arrange
    queueApi.request.mockResolvedValue(new ApiResult(new Error('boom')));

    // Act
    const result = await service.fetchRange(0, 25);

    // Assert
    expect(result).toEqual({items: [], totalCount: 0});
  });
});

describe('QueueEditFormRepositoryService', () => {
  it('updateEditForm_EmitsUpdatedCopy', () => {
    // Arrange
    const service = new QueueEditFormRepositoryService();
    const before = service.editForm;
    const emitted: boolean[] = [];
    service.editForm$.subscribe(f => emitted.push(f.editing));

    // Act
    service.updateEditForm(f => (f.editing = true));

    // Assert
    expect(emitted).toEqual([false, true]);
    expect(before.editing).toBe(false);
    expect(service.editForm).not.toBe(before);
  });
});
