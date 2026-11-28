# Devices and sessions

## Sub-features
- Session history page (`GET /api/session/history`): previously played files.
- Player menu (`more_vert` in the bottom bar): **Clear Session**
  (`DELETE /api/session`), **History**, **Queue**, **Go to Location**,
  **Go to Tracklist**.
- Admin page (`/admin`, admin/owner only): users (create, edit, delete) and
  devices (delete, `DELETE /api/device/{id}`).

## How to get to it (user POV)
Nav bar **History** lists past sessions; click one to resume it. The player
menu clears the session or jumps to the file's folder. Nav bar **Admin**
shows users and devices.

## Driving it with Playwright
No e2e spec yet. Pattern:
```ts
import {login, navigateTo, playFile} from './helpers';
await login(page);
await playFile(page, 'E2E Album', '02 Mid Tone.mp3');
await navigateTo(page, 'History');
await expect(page.locator('app-history-page app-node-list-item').first()).toContainText('02 Mid Tone');
await page.locator('app-audio-context-menu').getByRole('button').click();
await page.getByRole('menuitem', {name: 'Clear Session'}).click();
await expect(page.locator('app-audio-control app-session')).toBeHidden();
```
Evidence: the history page screenshot, and the player before and after
**Clear Session**. Side effect: a second device's player also clears.

## Gotchas
- These selectors are not covered by a spec; confirm them before relying on
  them, and add an `aria-label` to the menu button rather than a test id if
  it has none.
- Deleting a device or user ends their SignalR connection; do it last in a
  spec, never in tier 4.
- History is per user and shared across the run: assert on the newest entry.
