import {Injectable} from '@angular/core';
import {ReportBrowserDurationCommand} from '../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../main-content/file-explorer/models/file-explorer-file-node';
import {DeviceApiService} from '../api.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';

/**
 * Tells the server how long this browser says a directly played file is. The server knows the real duration: when they
 * differ the browser would also seek to the wrong place, and the device stops being offered that mime type for direct
 * play (WebKit bug 293310 for Safari and Ogg Opus), so it is greyed out until a transcode is requested.
 */
@Injectable({
  providedIn: 'root'
})
export class BrowserDurationService {
  // Browsers revise their estimate while a file loads: only a changed value is worth another report.
  private _reported = new Map<string, number>();

  constructor(
    private _deviceClient: DeviceApiService,
    private _nodePathConverter: NodePathConverterService
  ) {}

  /** Resolves true when this report made the server stop trusting the browser with the file's mime type. */
  public async report(file: FileExplorerFileNode, duration: number): Promise<boolean> {
    if (!Number.isFinite(duration) || duration <= 0 || this._reported.get(file.path.key) === duration) {
      return false;
    }

    this._reported.set(file.path.key, duration);

    const result = await this._deviceClient.request(
      'ReportBrowserDuration',
      client =>
        client.reportBrowserDuration(
          new ReportBrowserDurationCommand({
            nodePath: this._nodePathConverter.toRequestDto(file.path),
            duration
          })
        ),
      'Failed to report browser duration',
      {triggerLoading: false}
    );

    return result.result?.newlyUnreliable ?? false;
  }
}
