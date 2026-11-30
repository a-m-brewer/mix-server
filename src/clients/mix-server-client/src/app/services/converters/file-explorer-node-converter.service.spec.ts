import {beforeEach, describe, expect, it, vi} from 'vitest';
import {FileExplorerFileNodeResponse, TranscodeState} from '../../generated-clients/mix-server-clients';
import {FileExplorerFolderNode} from '../../main-content/file-explorer/models/file-explorer-folder-node';
import {FakeAudioElement} from '../../testing/fake-audio-element';
import {AudioElementRepositoryService} from '../audio-player/audio-element-repository.service';
import {UnreliablePlaybackRepositoryService} from '../repositories/unreliable-playback-repository.service';
import {FileExplorerNodeConverterService} from './file-explorer-node-converter.service';
import {FileMetadataConverterService} from './file-metadata-converter.service';
import {NodePathConverterService} from './node-path-converter.service';

describe('FileExplorerNodeConverterService', () => {
  let unreliable: UnreliablePlaybackRepositoryService;
  let transcodeState: TranscodeState;
  let converter: FileExplorerNodeConverterService;

  const file = () =>
    converter.fromFileExplorerFileNode({
      type: 'file',
      exists: true,
      creationTimeUtc: new Date(),
      playbackSupported: true,
      metadata: {},
      path: {},
      parent: {}
    } as unknown as FileExplorerFileNodeResponse);

  beforeEach(() => {
    localStorage.clear();
    unreliable = new UnreliablePlaybackRepositoryService();
    transcodeState = TranscodeState.None;
    const audio = new FakeAudioElement();
    audio.canPlayType.mockReturnValue('maybe');

    converter = new FileExplorerNodeConverterService(
      {
        fromResponse: () => ({isMedia: true, mimeType: 'audio/ogg', mediaInfo: null, transcodeState})
      } as unknown as FileMetadataConverterService,
      {fromDto: () => ({key: 'mixes/set.opus', absolutePath: '/media/mixes/set.opus'})} as unknown as NodePathConverterService,
      {audio: audio.asAudio()} as AudioElementRepositoryService,
      unreliable
    );
    vi.spyOn(converter, 'fromFileExplorerFolderNode').mockReturnValue({} as FileExplorerFolderNode);
  });

  it('fromFileExplorerFileNode_BrowserCanPlayIt_IsPlayable', () => {
    // Act
    const node = file();

    // Assert
    expect(node.clientPlaybackSupported).toBe(true);
    expect(node.disabled).toBe(false);
  });

  it('fromFileExplorerFileNode_FileTheBrowserMisreads_IsGreyedOut', () => {
    // Arrange
    unreliable.add('mixes/set.opus');

    // Act
    const node = file();

    // Assert
    expect(node.clientPlaybackSupported).toBe(false);
    expect(node.disabled).toBe(true);
  });

  it('fromFileExplorerFileNode_MisreadFileWithCompletedTranscode_IsPlayable', () => {
    // Arrange
    unreliable.add('mixes/set.opus');
    transcodeState = TranscodeState.Completed;

    // Act
    const node = file();

    // Assert
    expect(node.disabled).toBe(false);
  });
});
