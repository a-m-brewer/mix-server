import {beforeEach, describe, expect, it, vi} from 'vitest';
import {FileExplorerFileNodeResponse} from '../../generated-clients/mix-server-clients';
import {FileExplorerFolderNode} from '../../main-content/file-explorer/models/file-explorer-folder-node';
import {FakeAudioElement} from '../../testing/fake-audio-element';
import {AudioElementRepositoryService} from '../audio-player/audio-element-repository.service';
import {Device} from '../repositories/models/device';
import {PlaybackDeviceRepositoryService} from '../repositories/playback-device-repository.service';
import {FileExplorerNodeConverterService} from './file-explorer-node-converter.service';
import {FileMetadataConverterService} from './file-metadata-converter.service';
import {NodePathConverterService} from './node-path-converter.service';

describe('FileExplorerNodeConverterService', () => {
  let playbackDevice: PlaybackDeviceRepositoryService;
  let converter: FileExplorerNodeConverterService;

  const device = (capabilities: {[mimeType: string]: boolean}) =>
    new Device(
      'this',
      undefined!,
      undefined!,
      new Date(),
      true,
      true,
      true,
      capabilities,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );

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
    playbackDevice = new PlaybackDeviceRepositoryService();
    const audio = new FakeAudioElement();
    audio.canPlayType.mockReturnValue('maybe');

    converter = new FileExplorerNodeConverterService(
      {
        fromResponse: () => ({isMedia: true, mimeType: 'audio/ogg', mediaInfo: null, transcodeState: 0})
      } as unknown as FileMetadataConverterService,
      {fromDto: () => ({key: 'mixes/set.opus', absolutePath: '/media/mixes/set.opus'})} as unknown as NodePathConverterService,
      {audio: audio.asAudio()} as AudioElementRepositoryService,
      playbackDevice
    );
    vi.spyOn(converter, 'fromFileExplorerFolderNode').mockReturnValue({} as FileExplorerFolderNode);
  });

  it('fromFileExplorerFileNode_NoDeviceKnownYet_FollowsWhatTheBrowserClaims', () => {
    // Act
    const node = file();

    // Assert
    expect(node.disabled).toBe(false);
  });

  it('fromFileExplorerFileNode_DeviceThatCanPlayTheMimeType_IsPlayable', () => {
    // Arrange
    playbackDevice.requestPlaybackDevice = device({'audio/ogg': true});

    // Act
    const node = file();

    // Assert
    expect(node.disabled).toBe(false);
  });

  it('fromFileExplorerFileNode_DeviceThatCannotPlayTheMimeType_IsGreyedOutEvenThoughTheBrowserClaimsItCan', () => {
    // Arrange: the server reports false for a mime type it found the browser misreads
    playbackDevice.requestPlaybackDevice = device({'audio/ogg': false});

    // Act
    const node = file();

    // Assert
    expect(node.clientPlaybackSupported).toBe(true);
    expect(node.disabled).toBe(true);
  });
});
