# File explorer browse

## Sub-features
- Root listing of every `RootFolder:Children` entry (`GET /api/node`).
- Open a folder, go back up, sort mode toggle (**Sort Mode**,
  `POST /api/node/sort`), refresh (`POST /api/node/refresh`).
- Per-file **More actions** menu: **Add to Queue**, **Go to location**,
  **Request Transcode**, and (admin/owner) **Copy**, **Cut**, **Delete**,
  folder **Paste**.
- Clicking a file plays it (see [playback.md](playback.md)).

## How to get to it (user POV)
After login you are on `/files` (nav bar **Files**). Root folders are rows;
click a row to open it, click a file row to play it.

## Driving it with Playwright
```ts
import {fileRow, login, openFolder} from './helpers';
await login(page);
await expect(fileRow(page, 'E2E Album')).toBeVisible();
await openFolder(page, 'E2E Album');
await expect(fileRow(page, '01 Low Tone.mp3')).toBeVisible();
await fileRow(page, '03 High Tone.mp3').getByRole('button', {name: 'More actions'}).click();
```
Evidence: screenshot of the root listing and of the opened folder.

## Gotchas
- Rows are `app-node-list-item`; click `.node-list-item-content-container`
  (what `openFolder`/`playFile` do), not the row, or you may hit the menu
  button.
- The listing is paged (`GET /api/node` with `StartIndex`/`EndIndex`) and
  folders sort before files: in a folder with many subfolders the files are
  not in the DOM until you scroll. Scroll the last row into view in a
  `toPass` loop (see `scripts/smoke/smoke.spec.ts`).
- Root rows show the folder's base name (`/media/E2E Album` shows as
  `E2E Album`).
- Media metadata (duration, `isMedia`) is filled in by a background service
  after the listing appears; wait on the row, never on a timeout.
- **Copy/Cut/Delete/Paste write the media tree**: never in tier 4.
