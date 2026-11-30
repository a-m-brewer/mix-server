import {expect, Locator, test} from '@playwright/test';
import {expectAudioPaused, expectPlaying, fileRow, login, openFolder, playFile, player} from './helpers';

test('once the server finds the browser misreading a file, every file of that type is greyed out and offers a transcode', async ({
  page
}) => {
  // Arrange: from the moment it is switched on, this browser reads every track 25% too long, as Safari does for Ogg Opus
  await page.addInitScript(() => {
    const duration = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration')!;
    Object.defineProperty(HTMLMediaElement.prototype, 'duration', {
      get(this: HTMLMediaElement) {
        const value: number = duration.get!.call(this);
        return Number.isFinite(value) && (window as unknown as {skewDurations?: boolean}).skewDurations ? value * 1.25 : value;
      }
    });
  });
  await login(page);
  await playFile(page, 'E2E Album', '01 Low Tone.mp3');
  await expectPlaying(page);
  const played = fileRow(page, '01 Low Tone.mp3');
  const neverPlayed = fileRow(page, '02 Mid Tone.mp3');
  const greyedOut = (row: Locator) => row.locator('.node-list-item-container-disabled');

  // Act
  await page.evaluate(() => {
    (window as unknown as {skewDurations: boolean}).skewDurations = true;
    (window as unknown as {e2eAudio: HTMLMediaElement}).e2eAudio.dispatchEvent(new Event('durationchange'));
  });

  // Assert: the file that was playing stops, and so does every file of its type
  await expect(page.getByText(/reports the wrong length/)).toBeVisible();
  await expect(player(page).pause).toBeHidden();
  await expectAudioPaused(page);
  await expect(greyedOut(played)).toBeVisible();
  await expect(greyedOut(neverPlayed)).toBeVisible();
  await neverPlayed.getByRole('button', {name: 'More actions'}).click();
  await expect(page.getByRole('menuitem', {name: 'Request Transcode'})).toBeEnabled();
  await page.keyboard.press('Escape');

  // Assert: the server remembers it, so a reload greys them out again
  await page.goto('/files');
  await openFolder(page, 'E2E Album');
  await expect(greyedOut(played)).toBeVisible();
  await expect(greyedOut(neverPlayed)).toBeVisible();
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
