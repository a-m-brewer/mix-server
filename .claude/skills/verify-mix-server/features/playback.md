# Playback: play, pause, seek

## Sub-features
- Play a file from the explorer (creates the session, `POST /api/session`).
- Pause/resume from the bottom bar (`POST /api/session/playing`).
- Seek with the progress slider (`POST /api/session/seek`).
- **Next track** / back (`POST /api/session/skip`, `/back`).
- Player shows the file name (`app-session`) and position
  (`app-duration-display`).

## How to get to it (user POV)
Open a folder, click a file: the bottom bar shows its name and a **Pause**
button, and the position counts up. Press **Pause**; it becomes **Play**.
Drag the progress slider to seek.

## Driving it with Playwright
```ts
import {expectAudioPaused, expectPlaying, login, playFile, player} from './helpers';
await login(page);
const p = player(page);
await playFile(page, 'E2E Album', '01 Low Tone.mp3');
await expect(p.session).toContainText('Low Tone');
await expectPlaying(page);            // Pause visible, audio element playing, shown position advancing
await p.pause.click();
await expect(p.play).toBeVisible();
await expectAudioPaused(page);
// Seek (no e2e spec yet): the slider thumb is a range input.
await page.locator('app-audio-progress-slider').getByRole('slider').fill('30');
await expect.poll(p.currentTime).toBeGreaterThanOrEqual(30);
```
Evidence: screenshots while playing and after pausing; for seek, the shown
position before and after.

## Gotchas
- The `<audio>` element is never attached to the DOM: use
  `audioState`/`expectPlaying`/`expectAudioPaused`, never a DOM audio
  locator. They rely on `trackAudio` (installed by `login`).
- Buttons are matched with `exact: true` (`Play` vs `Play...`).
- Chromium needs `--autoplay-policy=no-user-gesture-required` and the
  insecure-origin flag for the docker host name (see
  `e2e/playwright.config.ts`).
- The seek snippet above is not covered by an e2e spec; confirm the selector
  works before relying on it.
- Playback state is per user and shared by every spec in a run: start each
  spec with its own `playFile`.
