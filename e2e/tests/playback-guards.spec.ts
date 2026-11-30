import {expect, test} from '@playwright/test';
import {expectAudioPaused, expectPlaying, fileRow, login, openFolder, playFile, player} from './helpers';

test('a file the browser reads another length for is greyed out and offers a transcode', async ({page}) => {
  // Arrange: this browser reads every track 25% too long, as Safari does for Ogg Opus
  await page.addInitScript(() => {
    const duration = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration')!;
    Object.defineProperty(HTMLMediaElement.prototype, 'duration', {
      get(this: HTMLMediaElement) {
        const value: number = duration.get!.call(this);
        return Number.isFinite(value) ? value * 1.25 : value;
      }
    });
  });
  await login(page);
  const row = fileRow(page, '01 Low Tone.mp3');

  // Act
  await playFile(page, 'E2E Album', '01 Low Tone.mp3');

  // Assert
  await expect(page.getByText(/reports the wrong length/)).toBeVisible();
  await expect(player(page).pause).toBeHidden();
  await expectAudioPaused(page);
  await expect(row.locator('.node-list-item-container-disabled')).toBeVisible();
  await row.getByRole('button', {name: 'More actions'}).click();
  await expect(page.getByRole('menuitem', {name: 'Request Transcode'})).toBeEnabled();
  await page.keyboard.press('Escape');

  // Assert: remembered, so a reload does not offer it again
  await page.goto('/files');
  await openFolder(page, 'E2E Album');
  await expect(row.locator('.node-list-item-container-disabled')).toBeVisible();
});

test('an audio error pauses playback so the player offers play again', async ({page}) => {
  // Arrange
  await login(page);
  await playFile(page, 'E2E Album', '02 Mid Tone.mp3');
  await expectPlaying(page);
  const p = player(page);

  // Act: the element reports an error but, like Safari after a decode error, keeps its position and duration
  await page.evaluate(() => (window as unknown as {e2eAudio: HTMLMediaElement}).e2eAudio.dispatchEvent(new Event('error')));

  // Assert
  await expect(p.play).toBeVisible();
  await expect(p.pause).toBeHidden();
  await expectAudioPaused(page);
  await expect(page.getByText(/playback stopped/)).toBeVisible();

  // Act
  await p.play.click();

  // Assert
  await expectPlaying(page);
});
