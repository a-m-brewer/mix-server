import {describe, expect, it, vi} from 'vitest';
import {FormGroup} from '@angular/forms';
import {TranscodeState} from '../../generated-clients/mix-server-clients';
import {FileExplorerNodeType} from './enums/file-explorer-node-type';
import {FileExplorerDataSource, FileExplorerFetchResult} from './file-explorer-data-source';
import {FileExplorerFileNode} from './models/file-explorer-file-node';
import {FileExplorerFolderNode} from './models/file-explorer-folder-node';
import {FileExplorerNode} from './models/file-explorer-node';
import {FileMetadata} from './models/file-metadata';
import {FolderSort} from './models/folder-sort';
import {MediaInfo} from './models/media-info';
import {NodePath, NodePathHeader} from './models/node-path';

const root = '/media';

function folderPath(relativePath: string): NodePath {
  return new NodePath(
    root,
    relativePath,
    relativePath,
    `${root}/${relativePath}`,
    '',
    new NodePathHeader(root, ''),
    false,
    relativePath === ''
  );
}

function filePath(folder: string, fileName: string): NodePath {
  const relativePath = folder === '' ? fileName : `${folder}/${fileName}`;
  return new NodePath(root, relativePath, fileName, `${root}/${relativePath}`, '.mp3', new NodePathHeader(root, folder), false, false);
}

function folderResult(folder: string, fileNames: string[]): FileExplorerFetchResult {
  const node = new FileExplorerFolderNode(folderPath(folder), FileExplorerNodeType.Folder, true, new Date(), false, true, null);
  const children = fileNames.map(
    fileName =>
      new FileExplorerFileNode(
        filePath(folder, fileName),
        FileExplorerNodeType.File,
        true,
        new Date(),
        new FileMetadata('audio/mpeg', true, null, TranscodeState.None),
        true,
        true,
        node
      )
  );

  return {children, totalCount: children.length, node, sort: FolderSort.Default};
}

function setMediaInfo(mediaInfo: MediaInfo): (node: FileExplorerNode) => void {
  return node => {
    if (node instanceof FileExplorerFileNode) {
      node.metadata.mediaInfo = mediaInfo;
    }
  };
}

function mediaInfoOf(dataSource: FileExplorerDataSource, fileName: string): MediaInfo | null | undefined {
  const node = dataSource.currentData.find(n => n?.path instanceof NodePath && n.path.fileName === fileName);
  return node instanceof FileExplorerFileNode ? node.metadata.mediaInfo : undefined;
}

describe('FileExplorerDataSource', () => {
  const mediaInfo = new MediaInfo('01:00:00', 320, new FormGroup({}) as never);

  it('updateNodeMetadata_AfterTheFolderResponse_UpdatesTheNode', async () => {
    // Arrange
    const dataSource = new FileExplorerDataSource(vi.fn(async () => folderResult('mixes', ['a.mp3', 'b.mp3'])));
    await dataSource.loadFolder(new NodePathHeader(root, 'mixes'));

    // Act
    dataSource.updateNodeMetadata(filePath('mixes', 'a.mp3'), setMediaInfo(mediaInfo));

    // Assert
    expect(mediaInfoOf(dataSource, 'a.mp3')).toBe(mediaInfo);
    expect(mediaInfoOf(dataSource, 'b.mp3')).toBeNull();
  });

  it('updateNodeMetadata_BeforeTheFolderResponse_AppliesItToTheFetchedNode', async () => {
    // Arrange
    // After a server restart the folder response can be built before the media info is read, and the
    // MediaInfoUpdated event can arrive before that response.
    let respond!: (result: FileExplorerFetchResult) => void;
    const dataSource = new FileExplorerDataSource(vi.fn(() => new Promise<FileExplorerFetchResult>(r => (respond = r))));
    const loading = dataSource.loadFolder(new NodePathHeader(root, 'mixes'));

    // Act
    dataSource.updateNodeMetadata(filePath('mixes', 'a.mp3'), setMediaInfo(mediaInfo));
    respond(folderResult('mixes', ['a.mp3', 'b.mp3']));
    await loading;

    // Assert
    expect(mediaInfoOf(dataSource, 'a.mp3')).toBe(mediaInfo);
    expect(mediaInfoOf(dataSource, 'b.mp3')).toBeNull();
  });

  it('updateNodeMetadata_ForAnotherFolder_IsNotApplied', async () => {
    // Arrange
    let respond!: (result: FileExplorerFetchResult) => void;
    const dataSource = new FileExplorerDataSource(vi.fn(() => new Promise<FileExplorerFetchResult>(r => (respond = r))));
    const loading = dataSource.loadFolder(new NodePathHeader(root, 'mixes'));

    // Act
    dataSource.updateNodeMetadata(filePath('other', 'a.mp3'), setMediaInfo(mediaInfo));
    respond(folderResult('mixes', ['a.mp3']));
    await loading;

    // Assert
    expect(mediaInfoOf(dataSource, 'a.mp3')).toBeNull();
  });
});
