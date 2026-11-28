import {expect, test} from '@playwright/test';
import {expectAudioPaused, expectPlaying, login, playFile, player} from './helpers';

test('playing a file plays it and pause stops it', async ({page}) => {
  // Arrange
  await login(page);
  const p = player(page);

  // Act
  await playFile(page, 'E2E Album', '01 Low Tone.mp3');

  // Assert
  await expect(p.session).toContainText('Low Tone');
  await expectPlaying(page);

  // Act
  await p.pause.click();

  // Assert
  await expect(p.play).toBeVisible();
  await expect(p.pause).toBeHidden();
  await expectAudioPaused(page);
});
