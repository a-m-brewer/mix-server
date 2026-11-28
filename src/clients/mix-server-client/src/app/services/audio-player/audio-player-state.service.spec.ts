import { beforeEach, describe, expect, it } from "vitest";
import { FileExplorerFileNode } from "../../main-content/file-explorer/models/file-explorer-file-node";
import { AudioPlayerStateModel } from "./models/audio-player-state-model";
import { AudioPlayerStateService } from "./audio-player-state.service";

describe('AudioPlayerStateService', () => {
  let service: AudioPlayerStateService;
  let emitted: AudioPlayerStateModel[];

  const node = (key: string) => {
    const n = { path: { key } } as unknown as FileExplorerFileNode;
    n.isEqual = (other => other?.path.key === key) as FileExplorerFileNode['isEqual'];
    return n;
  };

  beforeEach(() => {
    service = new AudioPlayerStateService();
    emitted = [];
    service.state$.subscribe(s => emitted.push(s));
  });

  it('setters_SameValueTwice_EmitOnce', () => {
    // Act
    service.playing = true;
    service.playing = true;
    service.queueItemId = 'item-1';
    service.queueItemId = 'item-1';
    service.node = node('a');
    service.node = node('a');

    // Assert
    expect(emitted).toHaveLength(4);
    expect(service.state.playing).toBe(true);
    expect(service.state.queueItemId).toBe('item-1');
    expect(service.state.node?.path.key).toBe('a');
  });

  it('setters_NewState_DoNotMutatePreviousState', () => {
    // Arrange
    const before = service.state;

    // Act
    service.playing = true;

    // Assert
    expect(before.playing).toBe(false);
    expect(service.state).not.toBe(before);
  });

  it('clear_PlayingFromQueue_ResetsToDefault', () => {
    // Arrange
    service.node = node('a');
    service.queueItemId = 'item-1';
    service.playing = true;

    // Act
    service.clear();

    // Assert
    expect(service.state.playing).toBe(false);
    expect(service.state.queueItemId).toBeUndefined();
    expect(service.state.node).toBeUndefined();
  });

  it('clear_PausedFileOutsideQueue_ClearsNode', () => {
    // Arrange
    service.node = node('a');

    // Act
    service.clear();

    // Assert
    expect(service.state.node).toBeUndefined();
  });

  it('clear_AlreadyDefault_DoesNotEmit', () => {
    // Act
    service.clear();

    // Assert
    expect(emitted).toHaveLength(1);
  });
});
