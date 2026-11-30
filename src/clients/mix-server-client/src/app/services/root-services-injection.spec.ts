import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Type} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {MIXSERVER_BASE_URL} from '../generated-clients/mix-server-clients';
import {UserService} from './admin/user.service';
import {
  DeviceApiService,
  NodeApiService,
  NodeManagementApiService,
  SessionApiService,
  TracklistApiService,
  QueueApiService,
  TranscodeApiService,
  UserApiService
} from './api.service';
import {AudioElementRepositoryService} from './audio-player/audio-element-repository.service';
import {AudioPlayerCapabilitiesService} from './audio-player/audio-player-capabilities.service';
import {AudioPlayerService} from './audio-player/audio-player.service';
import {AudioPlayerStateService} from './audio-player/audio-player-state.service';
import {AudioSessionService} from './audio-player/audio-session.service';
import {PlaybackDeviceService} from './audio-player/playback-device.service';
import {PlaybackDiagnosticsService} from './audio-player/playback-diagnostics.service';
import {TranscodeService} from './audio-player/transcode.service';
import {AuthenticationService} from './auth/authentication.service';
import {DeviceConverterService} from './converters/device-converter.service';
import {FileExplorerNodeConverterService} from './converters/file-explorer-node-converter.service';
import {FileMetadataConverterService} from './converters/file-metadata-converter.service';
import {NodePathConverterService} from './converters/node-path-converter.service';
import {PlaybackSessionConverterService} from './converters/playback-session-converter.service';
import {QueueConverterService} from './converters/queue-converter.service';
import {StreamUrlService} from './converters/stream-url.service';
import {TracklistConverterService} from './converters/tracklist-converter.service';
import {UserConverterService} from './converters/user-converter.service';
import {LoggingService} from './logging.service';
import {CopyNodeService} from './nodes/copy-node.service';
import {DeleteNodeService} from './nodes/delete-node.service';
import {NodeCacheService} from './nodes/node-cache.service';
import {CurrentPlaybackSessionRepositoryService} from './repositories/current-playback-session-repository.service';
import {DeviceRepositoryService} from './repositories/device-repository.service';
import {FileExplorerNodeRepositoryService} from './repositories/file-explorer-node-repository.service';
import {HistoryRepositoryService} from './repositories/history-repository.service';
import {InitializationRepositoryService} from './repositories/initialization-repository.service';
import {LoadingRepositoryService} from './repositories/loading-repository.service';
import {PlaybackDeviceRepositoryService} from './repositories/playback-device-repository.service';
import {UnreliablePlaybackRepositoryService} from './repositories/unreliable-playback-repository.service';
import {QueueEditFormRepositoryService} from './repositories/queue-edit-form-repository.service';
import {QueueRepositoryService} from './repositories/queue-repository.service';
import {RoleRepositoryService} from './repositories/role-repository.service';
import {ScrollContainerRepositoryService} from './repositories/scroll-container-repository.service';
import {UserRepositoryService} from './repositories/user-repository.service';
import {VisibilityRepositoryService} from './repositories/visibility-repository.service';
import {WindowSizeRepositoryService} from './repositories/window-size-repository.service';
import {SessionService} from './sessions/session.service';
import {DevicesSignalrClientService} from './signalr/devices-signalr-client.service';
import {FolderSignalrClientService} from './signalr/folder-signalr-client.service';
import {LogSignalrClientService} from './signalr/log-signalr-client.service';
import {MixServerSignalrConnectionServiceService} from './signalr/mix-server-signalr-connection-service.service';
import {QueueSignalrClientService} from './signalr/queue-signalr-client.service';
import {SessionSignalrClientService} from './signalr/session-signalr-client.service';
import {SignalrConnectionFactoryService} from './signalr/signalr-connection-factory.service';
import {UserSignalrClientService} from './signalr/user-signalr-client.service';
import {TitleService} from './title/title.service';
import {ToastService} from './toasts/toast-service';
import {TracklistFormService} from './tracklist/tracklist-form.service';

// Every @Injectable({providedIn: 'root'}) service outside generated-clients/. scripts/check-root-services.sh fails
// when a root service is missing here, so a new one cannot skip this spec.
// Shorthand properties keep the source names (the bundler may rename classes).
const rootServices: Record<string, Type<unknown>> = {
  UserService,
  DeviceApiService,
  NodeApiService,
  NodeManagementApiService,
  SessionApiService,
  TracklistApiService,
  QueueApiService,
  TranscodeApiService,
  UserApiService,
  AudioElementRepositoryService,
  AudioPlayerCapabilitiesService,
  AudioPlayerService,
  AudioPlayerStateService,
  AudioSessionService,
  PlaybackDeviceService,
  PlaybackDiagnosticsService,
  TranscodeService,
  AuthenticationService,
  DeviceConverterService,
  FileExplorerNodeConverterService,
  FileMetadataConverterService,
  NodePathConverterService,
  PlaybackSessionConverterService,
  QueueConverterService,
  StreamUrlService,
  TracklistConverterService,
  UserConverterService,
  LoggingService,
  CopyNodeService,
  DeleteNodeService,
  NodeCacheService,
  CurrentPlaybackSessionRepositoryService,
  DeviceRepositoryService,
  FileExplorerNodeRepositoryService,
  HistoryRepositoryService,
  InitializationRepositoryService,
  LoadingRepositoryService,
  PlaybackDeviceRepositoryService,
  UnreliablePlaybackRepositoryService,
  QueueEditFormRepositoryService,
  QueueRepositoryService,
  RoleRepositoryService,
  ScrollContainerRepositoryService,
  UserRepositoryService,
  VisibilityRepositoryService,
  WindowSizeRepositoryService,
  SessionService,
  DevicesSignalrClientService,
  FolderSignalrClientService,
  LogSignalrClientService,
  MixServerSignalrConnectionServiceService,
  QueueSignalrClientService,
  SessionSignalrClientService,
  SignalrConnectionFactoryService,
  UserSignalrClientService,
  TitleService,
  ToastService,
  TracklistFormService
};

describe('Root services injection', () => {
  // Specs that `new` a service cannot see a dependency loop (NG0200), which stops the app from bootstrapping. Only
  // the boundaries are stubbed: HTTP, and window.matchMedia (missing in jsdom). Injecting opens no SignalR connection.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({matches: false, addEventListener: vi.fn()}));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(Object.entries(rootServices))('inject_%s_RealProviders_NoCircularDependency', (_name, service) => {
    // Arrange
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), {provide: MIXSERVER_BASE_URL, useValue: ''}]
    });

    // Act
    const inject = () => TestBed.inject(service);

    // Assert
    expect(inject).not.toThrow();
  });
});
