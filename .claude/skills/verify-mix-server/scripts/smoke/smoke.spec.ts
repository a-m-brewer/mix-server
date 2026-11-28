// Tier 4 read-only smoke run against real media (see ../../SKILL.md). Mounted into the e2e Playwright runner
// image by ../smoke-real-media.sh; reuses the e2e helpers but logs in with the throwaway credentials it is given.
import {expect, Page, test} from '@playwright/test';
import {appendFileSync} from 'node:fs';
import {expectAudioPaused, expectPlaying, fileRow, openFolder, player, trackAudio} from '../tests/helpers';

const out = '/e2e/smoke-output';
const username = process.env['SMOKE_USERNAME']!;
const temporaryPassword = process.env['SMOKE_TEMPORARY_PASSWORD']!;
const password = process.env['SMOKE_PASSWORD']!;
const rootFolder = process.env['SMOKE_ROOT_NAME']!;
const playSeconds = Number(process.env['SMOKE_PLAY_SECONDS'] ?? '8');

// Endpoints that write media or tags, start ffmpeg transcodes, or delete/edit users, devices, sessions or queue
// items. Aborted before they leave the browser, and the run fails if the app even tries one. Everything else the UI
// calls (login, browse, play, session state) only writes the tmpfs DB.
const forbidden: Array<[method: string, path: RegExp]> = [
  ['*', /\/api\/nodemanagement/i],
  ['*', /\/api\/tracklist/i],
  ['*', /\/api\/transcode/i],
  ['DELETE', /\/api\//i],
  ['PUT', /\/api\/user/i],
  ['POST', /\/api\/user$/i],
];

async function guard(page: Page, attempts: string[]): Promise<void> {
  await page.route('**/api/**', route => {
    const request = route.request();
    const line = `${request.method()} ${new URL(request.url()).pathname}`;
    appendFileSync(`${out}/requests.log`, `${line}\n`);
    const blocked = forbidden.some(([method, path]) =>
      (method === '*' || method === request.method()) && path.test(new URL(request.url()).pathname));
    if (blocked) {
      attempts.push(line);
      return route.abort();
    }
    return route.continue();
  });
}

test('browse and briefly play real media, read-only', async ({page}) => {
  const attempts: string[] = [];
  await guard(page, attempts);
  await trackAudio(page);

  // First login on the throwaway instance: reset the temporary password.
  await page.goto('/auth/user/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', {exact: true}).fill(temporaryPassword);
  await page.getByRole('button', {name: 'Submit'}).click();
  await expect(page).toHaveURL(/\/auth\/user\/reset-password/);
  await page.getByLabel('New Password', {exact: true}).fill(password);
  await page.getByLabel('Confirm New Password').fill(password);
  await page.getByRole('button', {name: 'Submit'}).click();
  await expect(page).toHaveURL(/\/files/);

  // Folder listing: the configured root, then its contents.
  await expect(fileRow(page, rootFolder)).toBeVisible();
  await page.screenshot({path: `${out}/01-root-listing.png`, fullPage: true});
  await openFolder(page, rootFolder);
  const firstMp3 = page.locator('app-node-list-item').filter({hasText: /\.mp3/i}).first();
  // The listing is paged and folders sort first: scroll the last row into view until a file page loads.
  await expect(async () => {
    await page.locator('app-node-list-item').last().scrollIntoViewIfNeeded();
    await expect(firstMp3).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 60_000});
  await firstMp3.scrollIntoViewIfNeeded();
  await page.screenshot({path: `${out}/02-folder-listing.png`, fullPage: true});
  const fileName = (await firstMp3.innerText()).split('\n').find(l => /\.mp3/i.test(l))?.trim() ?? '';
  appendFileSync(`${out}/played.txt`, `${fileName}\n`);

  // Play a short stretch of one file, then pause.
  await firstMp3.locator('.node-list-item-content-container').click();
  const p = player(page);
  await expectPlaying(page);
  await page.waitForFunction(
    seconds => ((window as unknown as {e2eAudio?: HTMLMediaElement}).e2eAudio?.currentTime ?? 0) >= seconds,
    Math.min(playSeconds, 30), {timeout: 60_000});
  await page.screenshot({path: `${out}/03-playing.png`, fullPage: true});
  await p.pause.click();
  await expect(p.play).toBeVisible();
  await expectAudioPaused(page);
  await page.screenshot({path: `${out}/04-paused.png`, fullPage: true});

  expect(attempts, 'forbidden endpoints the UI tried to call').toEqual([]);
});
