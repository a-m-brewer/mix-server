# Queue

## Sub-features
- **Add to Queue** from a file's **More actions** menu (`POST /api/queue`).
- Queue page lists user-added items (icon `person_add`) before the folder's
  remaining files.
- **Next track** plays the user's queue item before the folder's next file.
- **Remove from Queue** (`DELETE /api/queue/item/{id}`), set position
  (`POST /api/queue/position`).

## How to get to it (user POV)
Play a file, open another file's **More actions** menu, choose **Add to
Queue**. Nav bar **Queue** (or player menu **Queue**) shows it. **Next
track** in the bottom bar plays it.

## Driving it with Playwright
```ts
import {addToQueue, expectPlaying, login, navigateTo, playFile, player} from './helpers';
await login(page);
await playFile(page, 'E2E Album', '01 Low Tone.mp3');
await addToQueue(page, '03 High Tone.mp3');
await navigateTo(page, 'Queue');
const userItem = page.locator('app-queue-page app-node-list-item').filter({has: page.getByText('person_add')});
await expect(userItem).toContainText('03 High Tone');
await player(page).next.click();
await expect(player(page).session).toContainText('03 High Tone');
await expectPlaying(page);
```
Evidence: screenshot of the queue page with the item, and of the player
after **Next track**.

## Gotchas
- A queue needs a playing session first; adding without one has nothing to
  queue after.
- The queue persists for the user across specs in a run: count only
  user-added items (`person_add`) and assert on names, not positions.
- `navigateTo` matches the nav button by its label suffix (the icon text is
  part of the accessible name).
