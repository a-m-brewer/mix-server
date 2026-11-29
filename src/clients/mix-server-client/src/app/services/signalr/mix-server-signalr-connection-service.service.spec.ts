import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {HubConnectionState} from '@microsoft/signalr';
import {FakeHubConnection} from '../../testing/fake-hub-connection';
import {AuthenticationService} from '../auth/authentication.service';
import {ServerConnectionState} from '../auth/enums/ServerConnectionState';
import {DeviceConverterService} from '../converters/device-converter.service';
import {FileExplorerNodeConverterService} from '../converters/file-explorer-node-converter.service';
import {FileMetadataConverterService} from '../converters/file-metadata-converter.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';
import {PlaybackSessionConverterService} from '../converters/playback-session-converter.service';
import {QueueConverterService} from '../converters/queue-converter.service';
import {UserConverterService} from '../converters/user-converter.service';
import {DevicesSignalrClientService} from './devices-signalr-client.service';
import {FolderSignalrClientService} from './folder-signalr-client.service';
import {LogSignalrClientService} from './log-signalr-client.service';
import {MixServerSignalrConnectionServiceService} from './mix-server-signalr-connection-service.service';
import {QueueSignalrClientService} from './queue-signalr-client.service';
import {SessionSignalrClientService} from './session-signalr-client.service';
import {SignalrConnectionFactoryService} from './signalr-connection-factory.service';
import {UserSignalrClientService} from './user-signalr-client.service';

describe('MixServerSignalrConnectionServiceService', () => {
  const hubEvents = [
    'DeviceUpdated',
    'DeviceDeleted',
    'DeviceStateUpdated',
    'FolderRefreshed',
    'FolderSorted',
    'FileExplorerNodeUpdated',
    'FileExplorerNodeDeleted',
    'MediaInfoUpdated',
    'MediaInfoRemoved',
    'CurrentQueueUpdated',
    'CurrentSessionUpdated',
    'PlaybackStateUpdated',
    'PauseRequested',
    'PlaybackGranted',
    'UserAdded',
    'UserUpdated',
    'UserDeleted'
  ];

  let connections: FakeHubConnection[];
  let factory: {buildConnection: Mock};
  let auth: {setServerConnectionStatus: Mock};
  let folderClient: FolderSignalrClientService;
  let service: MixServerSignalrConnectionServiceService;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    connections = [];
    factory = {
      buildConnection: vi.fn(() => {
        const connection = new FakeHubConnection();
        connections.push(connection);
        return connection.asHubConnection();
      })
    };
    auth = {setServerConnectionStatus: vi.fn()};
    folderClient = new FolderSignalrClientService(
      {} as FileMetadataConverterService,
      {} as FileExplorerNodeConverterService,
      {} as NodePathConverterService
    );

    service = new MixServerSignalrConnectionServiceService(
      auth as unknown as AuthenticationService,
      factory as unknown as SignalrConnectionFactoryService,
      new DevicesSignalrClientService({} as DeviceConverterService),
      folderClient,
      new LogSignalrClientService(),
      new QueueSignalrClientService({} as QueueConverterService),
      new SessionSignalrClientService({} as PlaybackSessionConverterService),
      new UserSignalrClientService({} as UserConverterService),
      'https://mix.example'
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('connect_BuildsCallbacksConnectionAndStartsIt', async () => {
    // Act
    await service.connect();

    // Assert
    expect(factory.buildConnection).toHaveBeenCalledWith('https://mix.example/callbacks');
    expect(connections[0].start).toHaveBeenCalledTimes(1);
  });

  it('connect_RegistersEveryHubEventExactlyOnce', async () => {
    // Act
    await service.connect();

    // Assert
    const counts = Object.fromEntries(hubEvents.map(e => [e, connections[0].handlerCount(e)]));
    expect(counts).toEqual(Object.fromEntries(hubEvents.map(e => [e, 1])));
    expect([...connections[0].handlers.keys()].sort()).toEqual([...hubEvents].sort());
  });

  it('connect_StartFails_SetsDisconnected', async () => {
    // Arrange
    factory.buildConnection.mockImplementationOnce(() => {
      const connection = new FakeHubConnection();
      connection.start.mockRejectedValue(new Error('negotiate failed'));
      connections.push(connection);
      return connection.asHubConnection();
    });

    // Act
    await service.connect();

    // Assert
    expect(auth.setServerConnectionStatus).toHaveBeenCalledWith(ServerConnectionState.Disconnected, 'Failed to start SignalR connection');
  });

  it('connection_Closed_SetsDisconnected', async () => {
    // Arrange
    await service.connect();

    // Act
    connections[0].fireClose(new Error('gone'));

    // Assert
    expect(auth.setServerConnectionStatus).toHaveBeenCalledWith(ServerConnectionState.Disconnected, 'SignalR connection closed');
  });

  it('connection_Reconnecting_SetsDisconnected', async () => {
    // Arrange
    await service.connect();

    // Act
    connections[0].fireReconnecting(new Error('blip'));

    // Assert
    expect(auth.setServerConnectionStatus).toHaveBeenCalledWith(ServerConnectionState.Disconnected, 'SignalR connection reconnecting');
  });

  it('connect_Started_EmitsConnected', async () => {
    // Arrange
    const connected = vi.fn();
    const folderClientConnected = vi.fn();
    service.connected$.subscribe(connected);
    folderClient.connected$().subscribe(folderClientConnected);

    // Act
    await service.connect();

    // Assert
    expect(connected).toHaveBeenCalledTimes(1);
    expect(folderClientConnected).toHaveBeenCalledTimes(1);
  });

  it('connect_StartFails_DoesNotEmitConnected', async () => {
    // Arrange
    factory.buildConnection.mockImplementationOnce(() => {
      const connection = new FakeHubConnection();
      connection.start.mockRejectedValue(new Error('negotiate failed'));
      connections.push(connection);
      return connection.asHubConnection();
    });
    const connected = vi.fn();
    service.connected$.subscribe(connected);

    // Act
    await service.connect();

    // Assert
    expect(connected).not.toHaveBeenCalled();
  });

  it('connection_Reconnected_EmitsConnected', async () => {
    // Arrange
    await service.connect();
    const connected = vi.fn();
    const folderClientConnected = vi.fn();
    service.connected$.subscribe(connected);
    folderClient.connected$().subscribe(folderClientConnected);

    // Act
    connections[0].fireReconnected('new-connection-id');

    // Assert
    expect(connected).toHaveBeenCalledTimes(1);
    expect(folderClientConnected).toHaveBeenCalledTimes(1);
  });

  it('disconnect_Connected_StopsConnectionOnce', async () => {
    // Arrange
    await service.connect();

    // Act
    await service.disconnect();
    await service.disconnect();

    // Assert
    expect(connections[0].stop).toHaveBeenCalledTimes(1);
  });

  it('disconnect_NeverConnected_DoesNothing', async () => {
    // Act
    await service.disconnect();

    // Assert
    expect(factory.buildConnection).not.toHaveBeenCalled();
  });

  it('disconnect_AlreadyDisconnected_DoesNotStop', async () => {
    // Arrange
    await service.connect();
    connections[0].state = HubConnectionState.Disconnected;

    // Act
    await service.disconnect();

    // Assert
    expect(connections[0].stop).not.toHaveBeenCalled();
  });

  it('connect_AfterDisconnect_RegistersHandlersOnNewConnectionOnly', async () => {
    // Arrange
    await service.connect();
    await service.disconnect();

    // Act
    await service.connect();

    // Assert
    expect(connections).toHaveLength(2);
    expect(hubEvents.every(e => connections[0].handlerCount(e) === 1)).toBe(true);
    expect(hubEvents.every(e => connections[1].handlerCount(e) === 1)).toBe(true);
  });
});
