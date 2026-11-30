import {describe, expect, it} from 'vitest';
import {FileExplorerFileNode} from '../../../main-content/file-explorer/models/file-explorer-file-node';
import {Device} from './device';

describe('Device', () => {
  const device = (isCurrentDevice: boolean, unreliable: string[] = []) => {
    const created = new Device(
      'device-1',
      undefined!,
      undefined!,
      new Date(),
      true,
      isCurrentDevice,
      true,
      {'audio/ogg': true},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
    created.isUnreliableFile = key => unreliable.includes(key);
    return created;
  };
  const file = (key: string, hasCompletedTranscode = false) =>
    ({hasCompletedTranscode, metadata: {mimeType: 'audio/ogg'}, path: {key}}) as unknown as FileExplorerFileNode;

  it('canPlay_SupportedMimeType_IsTrue', () => {
    // Act / Assert
    expect(device(true).canPlay(file('mixes/set.opus'))).toBe(true);
  });

  it('canPlay_FileTheBrowserMisreadsOnCurrentDevice_IsFalse', () => {
    // Act / Assert
    expect(device(true, ['mixes/set.opus']).canPlay(file('mixes/set.opus'))).toBe(false);
    expect(device(true, ['mixes/set.opus']).canPlay(file('mixes/other.opus'))).toBe(true);
  });

  it('canPlay_FileTheBrowserMisreadsOnAnotherDevice_IsTrue', () => {
    // Act / Assert
    expect(device(false, ['mixes/set.opus']).canPlay(file('mixes/set.opus'))).toBe(true);
  });

  it('canPlay_MisreadFileWithCompletedTranscode_IsTrue', () => {
    // Act / Assert
    expect(device(true, ['mixes/set.opus']).canPlay(file('mixes/set.opus', true))).toBe(true);
  });

  it('canPlay_NoFile_IsFalse', () => {
    // Act / Assert
    expect(device(true).canPlay(null)).toBe(false);
  });
});
