import {ClientType, DeviceType} from '../../../generated-clients/mix-server-clients';
import {FileExplorerFileNode} from '../../../main-content/file-explorer/models/file-explorer-file-node';
import {DeviceState} from './device-state';

export class Device {
  constructor(
    public id: string,
    public clientType: ClientType,
    public deviceType: DeviceType,
    public lastSeen: Date,
    public interactedWith: boolean,
    public isCurrentDevice: boolean,
    public online: boolean,
    public capabilities: {[mimeType: string]: boolean},
    public brand: string | undefined,
    public browserName: string | undefined,
    public model: string | undefined,
    public osName: string | undefined,
    public osVersion: string | undefined
  ) {}

  // Asks the repository of files this browser misreads (UnreliablePlaybackRepositoryService). A function, because lodash
  // cloneDeep copies a set but keeps functions, and the device list is cloned on every update.
  public isUnreliableFile: (fileKey: string) => boolean = () => false;

  public get displayName(): string {
    return `${this.brand ?? ''} ${this.model ?? ''} ${this.osName ?? ''} ${this.osVersion ?? ''} ${this.browserName ?? ''}`;
  }

  public get icon(): string {
    return 'devices';
  }

  canPlay(file?: FileExplorerFileNode | null): boolean {
    return (
      !!file &&
      (file.hasCompletedTranscode ||
        ((this.capabilities[file.metadata.mimeType] ?? false) && !(this.isCurrentDevice && this.isUnreliableFile(file.path.key))))
    );
  }

  updateFromState(state: DeviceState, currentUserId: string | null | undefined) {
    this.interactedWith = state.interactedWith && state.lastInteractedWith === currentUserId;
    this.online = state.online && state.lastInteractedWith === currentUserId;
    this.capabilities = state.capabilities;
  }
}
