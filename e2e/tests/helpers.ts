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
  await submitLogin(page, password);
  await expect(page).toHaveURL(/\/files/);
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
  },
});

/** Asserts the page's device is playing: pause button shown and the position advancing. */
export async function expectPlaying(page: Page): Promise<void> {
  const p = player(page);
  await expect(p.pause).toBeVisible();
  const start = await p.currentTime();
  await expect.poll(p.currentTime).toBeGreaterThan(start);
}
