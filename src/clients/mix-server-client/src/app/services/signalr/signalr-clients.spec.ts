import {beforeEach, describe, expect, it, type MockedObject, vi} from 'vitest';
import {HubConnectionState} from '@microsoft/signalr';
import {DeviceDto, DeviceStateDto, LogLevel, QueueSnapshotDto, UserDto} from '../../generated-clients/mix-server-clients';
import {FakeHubConnection} from '../../testing/fake-hub-connection';
import {AuthenticationService} from '../auth/authentication.service';
import {DeviceConverterService} from '../converters/device-converter.service';
import {FileExplorerNodeConverterService} from '../converters/file-explorer-node-converter.service';
import {FileMetadataConverterService} from '../converters/file-metadata-converter.service';
import {NodePathConverterService} from '../converters/node-path-converter.service';
import {QueueConverterService} from '../converters/queue-converter.service';
import {UserConverterService} from '../converters/user-converter.service';
import {Device} from '../repositories/models/device';
import {DeviceState} from '../repositories/models/device-state';
import {Queue} from '../repositories/models/queue';
import {User} from '../repositories/models/user';
import {NodePath} from '../../main-content/file-explorer/models/node-path';
import {DevicesSignalrClientService} from './devices-signalr-client.service';
import {FolderSignalrClientService} from './folder-signalr-client.service';
import {LogSignalrClientService} from './log-signalr-client.service';
import {MediaInfoRemovedEvent} from './models/media-info-event';
import {QueueSignalrClientService} from './queue-signalr-client.service';
import {SignalrConnectionFactoryService} from './signalr-connection-factory.service';
import {UserSignalrClientService} from './user-signalr-client.service';

describe('QueueSignalrClientService', () => {
  it('currentQueueUpdated_EmitsConvertedQueue', () => {
    // Arrange
    const queue = new Queue('item-1', null, null, []);
    const converter = {fromDto: vi.fn().mockReturnValue(queue)} as unknown as MockedObject<QueueConverterService>;
    const connection = new FakeHubConnection();
    const service = new QueueSignalrClientService(converter);
    service.registerMethods(connection.asHubConnection());
    const emitted: Queue[] = [];
    service.queue$().subscribe(q => emitted.push(q));

    // Act
    connection.emit('CurrentQueueUpdated', {currentQueuePosition: 'item-1', items: []});

    // Assert
    expect(emitted).toEqual([queue]);
    const dto = converter.fromDto.mock.calls[0][0];
    expect(dto).toBeInstanceOf(QueueSnapshotDto);
    expect(dto.currentQueuePosition).toBe('item-1');
  });
});

describe('DevicesSignalrClientService', () => {
  let converter: MockedObject<DeviceConverterService>;
  let connection: FakeHubConnection;
  let service: DevicesSignalrClientService;

  beforeEach(() => {
    converter = {fromDto: vi.fn(), fromStateDto: vi.fn()} as unknown as MockedObject<DeviceConverterService>;
    connection = new FakeHubConnection();
    service = new DevicesSignalrClientService(converter);
    service.registerMethods(connection.asHubConnection());
  });

  it('deviceUpdated_EmitsConvertedDevice', () => {
    // Arrange
    const device = {id: 'device-1'} as Device;
    converter.fromDto.mockReturnValue(device);
    const emitted: Device[] = [];
    service.deviceUpdated$.subscribe(d => emitted.push(d));

    // Act
    connection.emit('DeviceUpdated', {id: 'device-1'});

    // Assert
    expect(emitted).toEqual([device]);
    expect(converter.fromDto.mock.calls[0][0]).toBeInstanceOf(DeviceDto);
  });

  it('deviceStateUpdated_EmitsConvertedState', () => {
    // Arrange
    const state = {deviceId: 'device-1'} as DeviceState;
    converter.fromStateDto.mockReturnValue(state);
    const emitted: DeviceState[] = [];
    service.deviceStateUpdated$.subscribe(d => emitted.push(d));

    // Act
    connection.emit('DeviceStateUpdated', {deviceId: 'device-1', online: true});

    // Assert
    expect(emitted).toEqual([state]);
    expect(converter.fromStateDto.mock.calls[0][0]).toBeInstanceOf(DeviceStateDto);
  });

  it('deviceDeleted_EmitsDeviceId', () => {
    // Arrange
    const emitted: string[] = [];
    service.deviceDeleted$.subscribe(d => emitted.push(d));

    // Act
    connection.emit('DeviceDeleted', {deviceId: 'device-9'});

    // Assert
    expect(emitted).toEqual(['device-9']);
  });

  it('pageClosed_Connected_SendsPageClosed', () => {
    // Arrange
    connection.state = HubConnectionState.Connected;

    // Act
    service.pageClosed();

    // Assert
    expect(connection.send).toHaveBeenCalledWith('PageClosed');
  });
});

describe('UserSignalrClientService', () => {
  let converter: MockedObject<UserConverterService>;
  let connection: FakeHubConnection;
  let service: UserSignalrClientService;

  beforeEach(() => {
    converter = {fromDto: vi.fn()} as unknown as MockedObject<UserConverterService>;
    connection = new FakeHubConnection();
    service = new UserSignalrClientService(converter);
    service.registerMethods(connection.asHubConnection());
  });

  it('userAddedAndUpdated_EmitConvertedUsersOnTheirOwnStreams', () => {
    // Arrange
    const added = {userId: 'a'} as unknown as User;
    const updated = {userId: 'b'} as unknown as User;
    converter.fromDto.mockReturnValueOnce(added).mockReturnValueOnce(updated);
    const addedEvents: User[] = [];
    const updatedEvents: User[] = [];
    service.userAdded$.subscribe(u => addedEvents.push(u));
    service.userUpdated$.subscribe(u => updatedEvents.push(u));

    // Act
    connection.emit('UserAdded', {userId: 'a'});
    connection.emit('UserUpdated', {userId: 'b'});

    // Assert
    expect(addedEvents).toEqual([added]);
    expect(updatedEvents).toEqual([updated]);
    expect(converter.fromDto.mock.calls[0][0]).toBeInstanceOf(UserDto);
  });

  it('userDeleted_EmitsUserId', () => {
    // Arrange
    const emitted: string[] = [];
    service.userDeleted$.subscribe(u => emitted.push(u));

    // Act
    connection.emit('UserDeleted', {userId: 'user-3'});

    // Assert
    expect(emitted).toEqual(['user-3']);
  });
});

describe('FolderSignalrClientService', () => {
  it('mediaInfoRemoved_EmitsConvertedNodePaths', () => {
    // Arrange
    const path = {key: 'root/a.mp3'} as NodePath;
    const nodePathConverter = {fromDto: vi.fn().mockReturnValue(path)} as unknown as MockedObject<NodePathConverterService>;
    const connection = new FakeHubConnection();
    const service = new FolderSignalrClientService(
      {} as FileMetadataConverterService,
      {} as FileExplorerNodeConverterService,
      nodePathConverter
    );
    service.registerMethods(connection.asHubConnection());
    const emitted: MediaInfoRemovedEvent[] = [];
    service.mediaInfoRemoved$().subscribe(e => emitted.push(e));

    // Act
    connection.emit('MediaInfoRemoved', {
      nodePaths: [
        {rootPath: 'root', relativePath: 'a.mp3'},
        {rootPath: 'root', relativePath: 'b.mp3'}
      ]
    });

    // Assert
    expect(emitted).toEqual([{nodePaths: [path, path]}]);
    expect(nodePathConverter.fromDto).toHaveBeenCalledTimes(2);
  });
});

describe('LogSignalrClientService', () => {
  it('log_Connected_SendsLevelAndMessage', () => {
    // Arrange
    const connection = new FakeHubConnection();
    connection.state = HubConnectionState.Connected;
    const service = new LogSignalrClientService();
    service.registerMethods(connection.asHubConnection());

    // Act
    service.log(LogLevel.Warning, 'hello');

    // Assert
    expect(connection.send).toHaveBeenCalledWith('Log', {level: LogLevel.Warning, message: 'hello'});
  });

  it.each([
    [HubConnectionState.Connected, true],
    [HubConnectionState.Reconnecting, false],
    [HubConnectionState.Disconnected, false]
  ])('connected_State%s_Is%s', (state, expected) => {
    // Arrange
    const connection = new FakeHubConnection();
    connection.state = state;
    const service = new LogSignalrClientService();
    service.registerMethods(connection.asHubConnection());

    // Act / Assert
    expect(service.connected).toBe(expected);
  });

  it('connected_NotRegistered_IsFalse', () => {
    // Act / Assert
    expect(new LogSignalrClientService().connected).toBe(false);
  });

  it('log_NotRegistered_SendsNothing', () => {
    // Arrange
    const service = new LogSignalrClientService();

    // Act / Assert
    expect(() => service.log(LogLevel.Warning, 'hello')).not.toThrow();
  });
});

describe('SignalrConnectionFactoryService', () => {
  const service = new SignalrConnectionFactoryService({} as AuthenticationService);

  it.each([
    [0, 100],
    [1, 200],
    [8, 900],
    [9, 1000],
    [19, 1000]
  ])('calculateRetryDelay_After%iRetries_Waits%ims', (previousRetryCount, expected) => {
    // Act
    const delay = service.calculateRetryDelay({previousRetryCount, elapsedMilliseconds: 0, retryReason: new Error()});

    // Assert
    expect(delay).toBe(expected);
  });

  it('calculateRetryDelay_TwentyRetries_StopsRetrying', () => {
    // Act
    const delay = service.calculateRetryDelay({previousRetryCount: 20, elapsedMilliseconds: 0, retryReason: new Error()});

    // Assert
    expect(delay).toBeNull();
  });
});
