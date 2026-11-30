import {beforeEach, describe, expect, it, vi} from 'vitest';
import {NodePathRequestDto, ReportBrowserDurationCommand, ReportBrowserDurationResponse} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {ApiResult, DeviceApiService} from '../api.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';
import {BrowserDurationService} from './browser-duration.service';

describe('BrowserDurationService', () => {
  const pathDto = new NodePathRequestDto({rootPath: 'root', relativePath: 'mix.opus'});
  const file = {path: {key: 'root/mix.opus'}} as FileExplorerFileNode;
  let client: {reportBrowserDuration: ReturnType<typeof vi.fn>};
  let api: {request: ReturnType<typeof vi.fn>};
  let newlyUnreliable: boolean;
  let service: BrowserDurationService;

  beforeEach(() => {
    newlyUnreliable = false;
    client = {reportBrowserDuration: vi.fn()};
    api = {
      request: vi.fn(async (_name: string, call: (c: typeof client) => unknown) => {
        call(client);
        return new ApiResult(undefined, new ReportBrowserDurationResponse({newlyUnreliable}));
      })
    };
    service = new BrowserDurationService(
      api as unknown as DeviceApiService,
      {toRequestDto: () => pathDto} as unknown as NodePathConverterService
    );
  });

  it('report_Duration_SendsFilePathAndDurationAndResolvesWhatTheServerSays', async () => {
    // Arrange
    newlyUnreliable = true;

    // Act
    const unreliable = await service.report(file, 3620.7);

    // Assert
    expect(unreliable).toBe(true);
    const command = client.reportBrowserDuration.mock.calls[0][0] as ReportBrowserDurationCommand;
    expect(command.nodePath).toBe(pathDto);
    expect(command.duration).toBe(3620.7);
    expect(api.request).toHaveBeenCalledWith('ReportBrowserDuration', expect.any(Function), expect.any(String), {triggerLoading: false});
  });

  it('report_ServerFindsNothingWrong_ResolvesFalse', async () => {
    // Act / Assert
    expect(await service.report(file, 4086.4)).toBe(false);
  });

  it.each([NaN, Infinity, 0, -5])('report_DurationThatIsNotAPositiveNumber_%s_IsNotSent', async duration => {
    // Act
    const unreliable = await service.report(file, duration);

    // Assert
    expect(unreliable).toBe(false);
    expect(api.request).not.toHaveBeenCalled();
  });

  it('report_SameDurationAgain_IsSentOnlyOnce', async () => {
    // Act
    await service.report(file, 3620.7);
    await service.report(file, 3620.7);

    // Assert
    expect(api.request).toHaveBeenCalledTimes(1);
  });

  it('report_DurationTheBrowserRevised_IsSentAgain', async () => {
    // Act
    await service.report(file, 3620.7);
    await service.report(file, 3842.8);

    // Assert
    expect(api.request).toHaveBeenCalledTimes(2);
  });

  it('report_RequestFailed_ResolvesFalse', async () => {
    // Arrange
    api.request.mockResolvedValue(new ApiResult(new Error('offline')));

    // Act / Assert
    expect(await service.report(file, 3620.7)).toBe(false);
  });
});
