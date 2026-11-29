import {describe, expect, it, vi} from 'vitest';
import {Subject} from 'rxjs';
import {
  FileExplorerFileNodeResponse,
  QueueSnapshotDto,
  QueueSnapshotItemDto,
  QueueSnapshotItemType
} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {NodeCacheService} from '../nodes/node-cache.service';
import {FileExplorerNodeConverterService} from './file-explorer-node-converter.service';
import {QueueConverterService} from './queue-converter.service';

describe('QueueConverterService', () => {
  const create = () => {
    const fileUpdates = new Map<string, Subject<FileExplorerFileNode>>();
    const nodeConverter = {
      fromFileExplorerFileNode: vi.fn(
        (dto: FileExplorerFileNodeResponse) => ({path: {key: dto.path.relativePath}}) as unknown as FileExplorerFileNode
      )
    };
    const nodeCache = {
      getFileByNode$: vi.fn((node: FileExplorerFileNode) => {
        const updates = new Subject<FileExplorerFileNode>();
        fileUpdates.set(node.path.key, updates);
        return updates.asObservable();
      })
    };
    const converter = new QueueConverterService(
      nodeCache as unknown as NodeCacheService,
      nodeConverter as unknown as FileExplorerNodeConverterService
    );
    return {converter, fileUpdates};
  };
  const itemDto = (id: string) =>
    new QueueSnapshotItemDto({
      id,
      type: QueueSnapshotItemType.User,
      file: {path: {relativePath: `${id}.mp3`}} as FileExplorerFileNodeResponse
    });

  it('fromDto_MapsPositionsAndMarksCurrentItem', () => {
    // Arrange
    const {converter} = create();

    // Act
    const queue = converter.fromDto(
      new QueueSnapshotDto({
        currentQueuePosition: 'b',
        previousQueuePosition: 'a',
        nextQueuePosition: 'c',
        items: [itemDto('a'), itemDto('b'), itemDto('c')]
      })
    );

    // Assert
    expect(queue.currentQueuePosition).toBe('b');
    expect(queue.previousQueuePosition).toBe('a');
    expect(queue.nextQueuePosition).toBe('c');
    expect(queue.items.map(i => [i.id, i.isCurrentQueuePosition, i.file.path.key])).toEqual([
      ['a', false, 'a.mp3'],
      ['b', true, 'b.mp3'],
      ['c', false, 'c.mp3']
    ]);
    expect(queue.items[0].itemType).toBe(QueueSnapshotItemType.User);
  });

  it('fromDto_CachedFileUpdates_UpdateItemsUntilQueueDestroyed', () => {
    // Arrange
    const {converter, fileUpdates} = create();
    const queue = converter.fromDto(new QueueSnapshotDto({items: [itemDto('a')]}));
    const updated = {path: {key: 'a.mp3'}, disabled: true} as FileExplorerFileNode;
    const afterDestroy = {path: {key: 'a.mp3'}, disabled: false} as FileExplorerFileNode;

    // Act
    fileUpdates.get('a.mp3')!.next(updated);
    const fileBeforeDestroy = queue.items[0].file;
    queue.destroy();
    fileUpdates.get('a.mp3')!.next(afterDestroy);

    // Assert
    expect(fileBeforeDestroy).toBe(updated);
    expect(queue.items[0].file).toBe(updated);
    expect(fileUpdates.get('a.mp3')!.observed).toBe(false);
  });
});
