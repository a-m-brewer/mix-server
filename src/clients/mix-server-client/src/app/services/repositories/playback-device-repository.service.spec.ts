import {describe, expect, it, vi} from 'vitest';
import {Device} from './models/device';
import {PlaybackDeviceRepositoryService} from './playback-device-repository.service';
import {UnreliablePlaybackRepositoryService} from './unreliable-playback-repository.service';

describe('PlaybackDeviceRepositoryService', () => {
  const device = (id: string, capabilities: {[mimeType: string]: boolean} = {}) =>
    new Device(
      id,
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

  it('requestPlaybackDevice_SameDeviceAndCapabilities_DoesNotEmitAgain', () => {
    // Arrange
    const service = new PlaybackDeviceRepositoryService(new UnreliablePlaybackRepositoryService());
    service.requestPlaybackDevice = device('this', {'audio/ogg': true});
    const emitted = vi.fn();
    service.requestPlaybackDevice$.subscribe(emitted);
    emitted.mockClear();

    // Act
    service.requestPlaybackDevice = device('this', {'audio/ogg': true});

    // Assert
    expect(emitted).not.toHaveBeenCalled();
  });

  it('unreliableFileAdded_EmitsTheCurrentDeviceAgainSoNodesRecomputeWhatTheyCanPlay', () => {
    // Arrange
    localStorage.clear();
    const unreliable = new UnreliablePlaybackRepositoryService();
    const service = new PlaybackDeviceRepositoryService(unreliable);
    const current = device('this', {'audio/ogg': true});
    service.requestPlaybackDevice = current;
    const emitted: unknown[] = [];
    service.requestPlaybackDevice$.subscribe(d => emitted.push(d));
    emitted.length = 0;

    // Act
    unreliable.add('mixes/set.opus');

    // Assert
    expect(emitted).toEqual([current]);
  });
});
