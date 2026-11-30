import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {UnreliablePlaybackRepositoryService} from './unreliable-playback-repository.service';

describe('UnreliablePlaybackRepositoryService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('add_NewFile_IsKnownRememberedAndNotified', () => {
    // Arrange
    const service = new UnreliablePlaybackRepositoryService();
    const changed = vi.fn();
    service.changed$.subscribe(changed);

    // Act
    const added = service.add('mixes/set.opus');

    // Assert
    expect(added).toBe(true);
    expect(service.fileKeys.has('mixes/set.opus')).toBe(true);
    expect(changed).toHaveBeenCalledOnce();
    expect(new UnreliablePlaybackRepositoryService().fileKeys.has('mixes/set.opus')).toBe(true);
  });

  it('add_KnownFile_ReturnsFalseWithoutNotifying', () => {
    // Arrange
    const service = new UnreliablePlaybackRepositoryService();
    service.add('mixes/set.opus');
    const changed = vi.fn();
    service.changed$.subscribe(changed);

    // Act
    const added = service.add('mixes/set.opus');

    // Assert
    expect(added).toBe(false);
    expect(changed).not.toHaveBeenCalled();
  });

  it.each(['not json', '{"a":1}', 'null'])('constructor_CorruptStorage_%s_StartsEmpty', stored => {
    // Arrange
    localStorage.setItem('unreliableDirectPlayback', stored);

    // Act
    const service = new UnreliablePlaybackRepositoryService();

    // Assert
    expect(service.fileKeys.size).toBe(0);
  });

  it('add_StorageUnavailable_StillRemembersForThisPage', () => {
    // Arrange
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const service = new UnreliablePlaybackRepositoryService();

    // Act / Assert
    expect(service.add('mixes/set.opus')).toBe(true);
    expect(service.fileKeys.has('mixes/set.opus')).toBe(true);
  });
});
