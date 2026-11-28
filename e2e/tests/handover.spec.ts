import {expect, test} from '@playwright/test';
import {expectAudioPaused, expectPlaying, newDevice, playFile, player} from './helpers';

// Two browser contexts are two devices of the same user.
test('playback moves to the device that requests it and pauses the other', async ({browser}) => {
  // Arrange
  const deviceA = await newDevice(browser);
  const deviceB = await newDevice(browser);
  const a = player(deviceA);
  const b = player(deviceB);
  await playFile(deviceA, 'E2E Singles', 'Single Tone.mp3');
  await expectPlaying(deviceA);
  await expect(b.playingOn).toBeVisible();
  await expect(b.session).toContainText('Single Tone');

  // Act
  await deviceB.locator('app-switch-device-menu').getByRole('button').click();
  await deviceB.getByRole('menuitem', {name: 'Current Device'}).click();

  // Assert
  await expectPlaying(deviceB);
  await expect(b.playingOn).toBeHidden();
  // A's controls now remote-control B (they mirror B's playing session); A's own audio stops.
  await expect(a.playingOn).toBeVisible();
  await expectAudioPaused(deviceA);

  await deviceA.context().close();
  await deviceB.context().close();
});
