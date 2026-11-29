import {Browser, expect, Locator, Page} from '@playwright/test';

// Must match the InitialUser settings in docker-compose.yml.
export const username = 'e2e-user';
export const temporaryPassword = 'E2e-Temporary-P@ssw0rd';
// Set by first-login.setup.ts, which every spec depends on.
export const password = 'E2e-Reset-P@ssw0rd';

export async function submitLogin(page: Page, loginPassword: string): Promise<void> {
  await page.goto('/auth/user/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', {exact: true}).fill(loginPassword);
  await page.getByRole('button', {name: 'Submit'}).click();
}

/** Logs in through the UI. Each browser context is a separate device (the server assigns it a device id). */
export async function login(page: Page): Promise<void> {
  await trackAudio(page);
  await submitLogin(page, password);
  await expect(page).toHaveURL(/\/files/);
}

/**
 * Test-only instrumentation (no app change): the player's audio element is never attached to the DOM, so remember
 * the element the app last called play() on.
 */
export async function trackAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      (window as unknown as {e2eAudio: HTMLMediaElement}).e2eAudio = this;
      return play.call(this);
    };
  });
}

/** The app's audio element state, or null if it never called play(). */
export function audioState(page: Page): Promise<{paused: boolean; currentTime: number} | null> {
  return page.evaluate(() => {
    const audio = (window as unknown as {e2eAudio?: HTMLMediaElement}).e2eAudio;
    return audio ? {paused: audio.paused, currentTime: audio.currentTime} : null;
  });
}

/** A new browser context (so a new device), logged in. */
export async function newDevice(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page);
  return page;
}

export function fileRow(page: Page, name: string): Locator {
  return page.locator('app-node-list-item').filter({hasText: name});
}

export async function openFolder(page: Page, name: string): Promise<void> {
  await fileRow(page, name).locator('.node-list-item-content-container').click();
}

export async function playFile(page: Page, folder: string, file: string): Promise<void> {
  await page.goto('/files');
  await openFolder(page, folder);
  await fileRow(page, file).locator('.node-list-item-content-container').click();
}

export const player = (page: Page) => ({
  play: page.locator('app-audio-control').getByRole('button', {name: 'Play', exact: true}),
  pause: page.locator('app-audio-control').getByRole('button', {name: 'Pause', exact: true}),
  next: page.locator('app-audio-control').getByRole('button', {name: 'Next track'}),
  session: page.locator('app-audio-control app-session'),
  playingOn: page.locator('#playing-on-text'),
  /** Playback position shown by the player, in seconds. */
  currentTime: async (): Promise<number> => {
    const text = await page.locator('app-audio-progress-slider app-duration-display').first().innerText();
    const [hours, minutes, seconds] = text.trim().split(':').map(Number);
    return hours * 3600 + minutes * 60 + seconds;
  }
});

/** Asserts this device is playing: pause button shown, its audio element playing and the shown position advancing. */
export async function expectPlaying(page: Page): Promise<void> {
  const p = player(page);
  await expect(p.pause).toBeVisible();
  await expect.poll(async () => (await audioState(page))?.paused).toBe(false);
  const audioStart = (await audioState(page))!.currentTime;
  await expect.poll(async () => (await audioState(page))!.currentTime).toBeGreaterThan(audioStart);
  const shownStart = await p.currentTime();
  await expect.poll(p.currentTime).toBeGreaterThan(shownStart);
}

/** Asserts this device's audio element is not playing (paused, or never started). */
export async function expectAudioPaused(page: Page): Promise<void> {
  await expect.poll(async () => (await audioState(page))?.paused ?? true).toBe(true);
}

export async function addToQueue(page: Page, file: string): Promise<void> {
  await fileRow(page, file).getByRole('button', {name: 'More actions'}).click();
  await page.getByRole('menuitem', {name: 'Add to Queue'}).click();
}

export async function navigateTo(page: Page, label: 'Files' | 'Queue' | 'History'): Promise<void> {
  await page
    .locator('app-nav-bar')
    .getByRole('button', {name: new RegExp(`${label}$`)})
    .click();
}
