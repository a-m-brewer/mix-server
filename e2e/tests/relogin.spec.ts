import {expect, test} from '@playwright/test';
import {expectPlaying, login, password, playFile, player, username} from './helpers';

test('signing in again as a new device in the same page loads the stream and the duration', async ({page}) => {
  // Arrange
  await login(page);
  await playFile(page, 'E2E Album', '03 High Tone.mp3');
  await expectPlaying(page);
  await player(page).pause.click();
  const shownDuration = async (): Promise<number> => {
    const text = await page.locator('app-audio-progress-slider app-duration-display').last().innerText();
    const [hours, minutes, seconds] = text.trim().split(':').map(Number);
    return hours * 3600 + minutes * 60 + seconds;
  };
  await expect.poll(shownDuration).toBeGreaterThan(0);
  // Cleared Safari storage takes the device id with it, so the next sign-in registers a new device.
  await page.evaluate(() => {
    localStorage.removeItem('deviceId');
    (window as unknown as {sameDocument: boolean}).sameDocument = true;
  });
  await page.locator('app-nav-bar').getByRole('button', {name: 'Menu'}).click();
  await page.getByRole('menuitem', {name: /Logout/}).click();
  await expect(page).toHaveURL(/\/auth\/user\/login/);

  // Act: signed in again in the same page, without a reload
  const stream = page.waitForResponse(response => response.url().includes('/api/stream/'));
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', {exact: true}).fill(password);
  await page.getByRole('button', {name: 'Submit'}).click();

  // Assert
  expect((await stream).status()).toBe(206);
  await expect.poll(shownDuration).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as {sameDocument?: boolean}).sameDocument)).toBe(true);
});
