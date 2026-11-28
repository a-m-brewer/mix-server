# Two-device handover

## Sub-features
- Each browser context is its own device (`GET /api/device`).
- A second device mirrors the session and shows **Playing on** text
  (`#playing-on-text`).
- The device menu (`app-switch-device-menu`) moves playback
  (`POST /api/session/request-playback`); the old device pauses and becomes a
  remote control.
- Pause from a remote device (`POST /api/session/request-pause`).

## How to get to it (user POV)
Log in on two browsers. Play on A; B's bottom bar shows the file and
"Playing on ...". On B open the computer-icon device menu and choose
**Current Device**: B plays, A stops.

## Driving it with Playwright
```ts
import {expectAudioPaused, expectPlaying, newDevice, playFile, player} from './helpers';
const deviceA = await newDevice(browser);
const deviceB = await newDevice(browser);
await playFile(deviceA, 'E2E Singles', 'Single Tone.mp3');
await expectPlaying(deviceA);
await expect(player(deviceB).playingOn).toBeVisible();
await deviceB.locator('app-switch-device-menu').getByRole('button').click();
await deviceB.getByRole('menuitem', {name: 'Current Device'}).click();
await expectPlaying(deviceB);
await expect(player(deviceA).playingOn).toBeVisible();
await expectAudioPaused(deviceA);
await deviceA.context().close();
await deviceB.context().close();
```
Evidence: screenshots of both devices after the switch (B playing, A showing
"Playing on").

## Gotchas
- Use `newDevice(browser)` (new context), not a second page in the same
  context: same context means same device.
- Close both contexts at the end, or later specs see extra devices in the
  menu.
- The device menu button is disabled until the device list loads; wait for
  it via the click's auto-wait, never a sleep.
