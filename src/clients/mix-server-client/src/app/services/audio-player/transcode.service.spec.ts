import {describe, expect, it, vi} from 'vitest';
import {NodePathRequestDto, RequestTranscodeCommand} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {ApiResult, TranscodeApiService} from '../api.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';
import {TranscodeService} from './transcode.service';

describe('TranscodeService', () => {
  it('requestTranscode_SendsFilePathKeyedByNode', async () => {
    // Arrange
    const pathDto = new NodePathRequestDto({rootPath: 'root', relativePath: 'mix.flac'});
    const converter = {toRequestDto: vi.fn().mockReturnValue(pathDto)} as unknown as NodePathConverterService;
    const client = {requestTranscode: vi.fn()};
    const api = {
      request: vi.fn(async (_key: string, call: (c: typeof client) => unknown) => {
        call(client);
        return new ApiResult();
      })
    };
    const file = {path: {key: 'root/mix.flac'}} as FileExplorerFileNode;

    // Act
    await new TranscodeService(converter, api as unknown as TranscodeApiService).requestTranscode(file);

    // Assert
    expect(api.request).toHaveBeenCalledWith('root/mix.flac', expect.any(Function), 'Failed to request transcode file');
    const command = client.requestTranscode.mock.calls[0][0] as RequestTranscodeCommand;
    expect(command.nodePath).toBe(pathDto);
  });
});
