import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { CurrentSessionUpdatedDto, PlaybackSessionDto, QueueSnapshotDto, SetQueuePositionCommand } from "../../generated-clients/mix-server-clients";
import { ApiResult, QueueApiService, SessionApiService } from "../api.service";
import { NodePathConverterService } from "../converters/node-path-converter.service";
import { PlaybackSessionConverterService } from "../converters/playback-session-converter.service";
import { QueueConverterService } from "../converters/queue-converter.service";
import { CurrentPlaybackSessionRepositoryService } from "../repositories/current-playback-session-repository.service";
import { PlaybackSession } from "../repositories/models/playback-session";
import { Queue } from "../repositories/models/queue";
import { QueueRepositoryService } from "../repositories/queue-repository.service";
import { SessionService } from "./session.service";

describe('SessionService', () => {
  let response: CurrentSessionUpdatedDto;
  let sessionClient: Record<'skip' | 'back' | 'end' | 'clearCurrentSession', Mock>;
  let queueClient: { setQueuePosition: Mock };
  let repository: { currentSession: PlaybackSession | null | undefined };
  let queueRepository: { setNextQueue: Mock };
  let sessionConverter: { fromDto: Mock };
  let queueConverter: { fromDto: Mock };
  let service: SessionService;

  const apiFor = <T>(client: T) => ({
    request: vi.fn(async (_key: unknown, call: (c: T) => unknown) => {
      call(client);
      return new ApiResult(undefined, response);
    })
  });
  const flushPromises = async () => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
  };

  beforeEach(() => {
    response = new CurrentSessionUpdatedDto({ session: new PlaybackSessionDto({ id: 'session-2' } as PlaybackSessionDto), queue: new QueueSnapshotDto({ items: [] }) });
    sessionClient = { skip: vi.fn(), back: vi.fn(), end: vi.fn(), clearCurrentSession: vi.fn() };
    queueClient = { setQueuePosition: vi.fn() };
    repository = { currentSession: undefined };
    queueRepository = { setNextQueue: vi.fn() };
    sessionConverter = { fromDto: vi.fn(() => ({ id: 'session-2' }) as PlaybackSession) };
    queueConverter = { fromDto: vi.fn(() => new Queue('item-2', null, null, [])) };

    service = new SessionService(
      sessionConverter as unknown as PlaybackSessionConverterService,
      repository as unknown as CurrentPlaybackSessionRepositoryService,
      {} as NodePathConverterService,
      apiFor(sessionClient) as unknown as SessionApiService,
      apiFor(queueClient) as unknown as QueueApiService,
      queueConverter as unknown as QueueConverterService,
      queueRepository as unknown as QueueRepositoryService);
  });

  it.each([
    ['skip', 'skip'],
    ['back', 'back'],
    ['setSessionEnded', 'end'],
    ['clearSession', 'clearCurrentSession']
  ] as const)('%s_CallsServerAndAppliesSessionAndQueue', async (method, clientMethod) => {
    // Act
    service[method]();
    await flushPromises();

    // Assert
    expect(sessionClient[clientMethod]).toHaveBeenCalledTimes(1);
    expect(repository.currentSession?.id).toBe('session-2');
    expect(queueRepository.setNextQueue.mock.calls[0][0].currentQueuePosition).toBe('item-2');
  });

  it('skip_ServerReturnsNoSession_ClearsCurrentSession', async () => {
    // Arrange
    response = new CurrentSessionUpdatedDto({ queue: new QueueSnapshotDto({ items: [] }) });

    // Act
    service.skip();
    await flushPromises();

    // Assert
    expect(repository.currentSession).toBeNull();
    expect(sessionConverter.fromDto).not.toHaveBeenCalled();
    expect(queueRepository.setNextQueue).toHaveBeenCalledTimes(1);
  });

  it('setQueuePosition_SendsQueueItemId', async () => {
    // Act
    service.setQueuePosition('item-7');
    await flushPromises();

    // Assert
    const command = queueClient.setQueuePosition.mock.calls[0][0] as SetQueuePositionCommand;
    expect(command.queueItemId).toBe('item-7');
    expect(repository.currentSession?.id).toBe('session-2');
  });
});
