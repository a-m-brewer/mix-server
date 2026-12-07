# Features: how to drive each one as a user

One file per feature, each with the same four sections: **Sub-features**,
**How to get to it (user POV)**, **Driving it with Playwright**, **Gotchas**.
Selectors are the accessible names used by the e2e specs in `e2e/tests/`
and the helpers in `e2e/tests/helpers.ts`; import those helpers instead of
re-writing them.

| Feature | File | e2e spec |
| --- | --- | --- |
| Login, first-login password reset, logout | [login.md](login.md) | `first-login.setup.ts`, `relogin.spec.ts` |
| File explorer browse | [file-explorer.md](file-explorer.md) | `explorer.spec.ts` |
| Playback: play, pause, seek | [playback.md](playback.md) | `playback.spec.ts`, `playback-guards.spec.ts` (seek: none) |
| Queue | [queue.md](queue.md) | `queue.spec.ts` |
| Two-device handover | [handover.md](handover.md) | `handover.spec.ts` |
| Devices and sessions (history, clear, admin devices) | [devices-and-sessions.md](devices-and-sessions.md) | none |

Evidence for every feature: a screenshot or trace of the action and of the
resulting state, plus the side effect where it lands (other device, queue
page, history, server log). See SKILL.md "Evidence".
