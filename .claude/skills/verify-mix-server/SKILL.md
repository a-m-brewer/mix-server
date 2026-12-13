---
name: verify-mix-server
description: Verify a change to mix-server, the web audio player for long DJ mixes (ASP.NET Core 10 API with EF Core/SQLite, SignalR and ffmpeg, plus the Angular web player it serves). Use before handing off or claiming a change works, to launch and drive the app as a user (login, file explorer, playback, queue, two-device handover), and for the read-only smoke run against real media on the agent host. Tiered from a 1-minute host check to Playwright in Docker.
---

# Verify mix-server

`AGENTS.md` (already loaded through `CLAUDE.md`) is the source of truth for
build, test and style rules. This skill says which checks to run, how far to
go, how to drive the running app and what counts as proof. Paths are relative
to the repo root.

## Pick a tier, stop when it is enough

| Tier | Command | Covers | Time (agent host) |
| --- | --- | --- | --- |
| 1 | `make verify-fast` | `make lint`, backend unit + integration tests, client Vitest specs, `check-generated-client` (host-native) | ~70 s |
| 2 | `make verify` | tier 1 + `test-unit` (Release build, tests, client lint/specs and production build in Docker) + `test-image` | ~2.5 min warm cache, longer cold |
| 3 | `make verify-e2e` | production image + Playwright specs in Docker with generated sine-tone mp3s | ~30 s after tier 2, minutes cold |
| 4 | `scripts/smoke-real-media.sh` (this skill) | read-only browse + short play of real media | ~60 s incl. the `find` |

- **Tier 1** for any change, and the loop to rerun while you iterate. It is
  not enough on its own at hand-off: AGENTS.md asks for tier 2 then.
- **Tier 2** before handing off any code change (AGENTS.md "Always" asks for
  `make test-unit`), and always after touching controllers/DTOs, the
  Dockerfile, packages or the production build. Stop here when
  nothing user-visible changed.
- **Tier 3** when the change is user-visible: UI, playback, auth, SignalR,
  queue, routing, static file serving or the production image entrypoint.
  Stop here unless the change depends on real-world files (odd names, big
  folders, tags, codecs, deep trees) that sine tones cannot represent.
- **Tier 4** only on the `agent` host, only when tier 3 passed and real media
  matters. It is **not part of CI** and never replaces tiers 1-3.

A tier that fails ends the run: fix the cause, rerun that tier, then continue.
Do not skip ahead to a higher tier to "see if it works".

## Launch

Bootstrap once per checkout (worktrees start without `node_modules` or a
restored solution): `make bootstrap`, or at least
`npm ci --prefix src/clients/mix-server-client` and `dotnet restore MixServer.sln`.

Host dev run (tiers 1-2 do not need it; use it for manual driving only):
```bash
dotnet watch --project src/api/MixServer/MixServer.csproj   # API + built client: http://localhost:5225
cd src/clients/mix-server-client && npx ng serve            # live-reload UI: http://localhost:4200
```
The host run uses `data/` (the developer's real DB and media via
`appsettings.Local.json`). Never use it for tier 4, and never create, delete or
edit files under `data/` while verifying.

Production image (tiers 3-4 and anything that must match deployment):
`make test-image` builds `mix-server:test`. It reads its DB at `/data`, cache
at `/cache`, and root folders from `MIX_SERVER_RootFolder__Children`
(`;`-separated); see `e2e/docker-compose.yml` for the full set of env vars
(`HostSettings__ValidUrls`, `Jwt__SecurityKey`, `InitialUser__*`).

## Doctor

One read-only check before driving a running instance:
```bash
.claude/skills/verify-mix-server/scripts/doctor.sh                       # host run on :5225
URL=http://localhost:5225 .claude/skills/verify-mix-server/scripts/doctor.sh
.claude/skills/verify-mix-server/scripts/doctor.sh --container <name>    # a mix-server container
```
It fails unless (1) the running DLL or image is newer than every tracked API and
client source file (right build), (2) the listener on the port is a process from
this checkout, or the named container is running (port is ours, not someone
else's dev server), and (3) `/` returns 200 and `/api/node` without a token
returns 401 (the app is served and auth is enforced). It only sends GETs.
If it fails: rebuild, or stop *your own* stale process; never kill a process
you did not start.

## Drive

Drive the app as a user through the browser, with Playwright, in the runner
image (`mix-server-e2e-playwright`, built by `make verify-e2e`). The per-feature
guides say where each feature lives and which accessible names to use:

- [features/README.md](features/README.md) (index)
- [login and password reset](features/login.md)
- [file explorer browse](features/file-explorer.md)
- [playback: play, pause, seek](features/playback.md)
- [queue](features/queue.md)
- [two-device handover](features/handover.md)
- [devices and sessions](features/devices-and-sessions.md)

New e2e coverage goes in `e2e/tests/*.spec.ts` (rules in AGENTS.md "Browser
e2e"). For a one-off exploration, copy the pattern of
`scripts/smoke/smoke.spec.ts`: mount your spec into the runner image next to
`/e2e/tests/helpers.ts` and run `./node_modules/.bin/playwright test -c <config>`.

## Evidence

A check counts only if it meets all of these:

- **Real user path.** Go through the UI or the public HTTP/SignalR API the
  client uses, against a real server process (in-process `MixServerFactory`
  for integration tests, the production image for e2e). Calling a handler or
  setting component state directly is a unit test, not verification.
- **Capture the action and the resulting state** (user-visible changes,
  tier 3+; for other changes the tier 1-2 output is the evidence). A
  screenshot or Playwright trace of the click *and* of what changed (player shows the file, pause button
  visible, position advancing), not just "no error".
- **Verify side effects** where they land: the other device's player
  (handover), the queue page after adding, `GET /api/session/history`
  for history, the server log for errors (`e2e/output/mix-server.log`).
  Audio: the audio element is detached, so use `audioState`/`expectPlaying`/
  `expectAudioPaused` from `e2e/tests/helpers.ts` (position must advance).
- **Mocks only at production boundaries**: the generated HTTP clients,
  `HubConnection` (`src/app/testing/FakeHubConnection`), the audio element
  (`FakeAudioElement`), ffmpeg/file system in backend unit tests. Never mock
  the unit under test or the services between it and the boundary.
- **Quote the command and its result** (pass counts, exit code, duration) in
  your report; say plainly which tiers or features you did not verify.

Where evidence lands: tier 3 writes `e2e/output/` (gitignored: traces,
screenshots, HTML report, `mix-server.log`); tier 4 writes
`~/mix-server-evidence/smoke-<timestamp>/`. Both survive cleanup.

## Cleanup

- Kill only what you started: your `dotnet watch`/`ng serve` (by the PID you
  started), containers and networks you created (by name). `make verify-e2e`
  and the smoke script tear down their own stacks, also on failure.
- Never `docker system prune`, never stop containers you did not start (the
  agent host runs other stacks), never restart host services.
- Never delete evidence (`e2e/output/`, `~/mix-server-evidence/`), and never
  commit it.

## Helpers

All executable, run from the repo root:

- `.claude/skills/verify-mix-server/scripts/doctor.sh [--container <name>]`:
  the Doctor check above.
- `.claude/skills/verify-mix-server/scripts/smoke-real-media.sh [MEDIA_ROOT] [SUBFOLDER]`:
  tier 4 (defaults `/mnt/thecube/media` and `Mixes`). Uses
  `scripts/smoke/smoke.spec.ts` and `scripts/smoke/playwright.smoke.config.ts`.

## Tier 4: read-only smoke run against real media (agent host)

**HARD SAFETY RULES. Read all before running anything.**

1. **Never write anything under the media tree** (`/mnt/thecube/media`, Adam's
   TheCube NFS share): no tags, no copies, no deletes, no renames, no marker
   files, no `touch`. On the host, only `ls` and `find` may read it.
2. **Never use the repo's dev DB or `data/`** (Adam's real data), and never
   the host dev run. Use the production image (`mix-server:test`) in Docker.
3. **Mount only read-only**: the script bind-mounts `MEDIA_ROOT/SUBFOLDER` with
   `readonly` to `/media/SUBFOLDER` and aborts unless `docker inspect` reports
   `"RW":false`. `/data`, `/cache` and `/tmp` are tmpfs.
4. **Isolated network, throwaway secrets**: an `--internal` Docker network, no
   published port, an admin user `smoke-admin` with a random password and a
   random JWT signing key per run. Nothing persists after the run.
5. **Forbidden in this tier** (the spec aborts these requests in the browser
   and fails the run if the UI tries one):
   - `POST`/`DELETE /api/nodemanagement` (copy/move/delete files); UI: file
     context menu **Copy**, **Cut**, **Delete**, and the folder **Paste** button.
   - `POST /api/tracklist` (writes tags into the mp3) and
     `POST /api/tracklist/import`; UI: the tracklist page **Save** and
     **Import** buttons.
   - `POST /api/transcode` (starts ffmpeg); UI: **Request Transcode**.
   - Every `DELETE /api/*` (device, session, queue item, user) and
     `POST`/`PUT /api/user` (create/edit users); UI: **Clear Session** (player menu),
     **Remove from Queue**, the Admin page (users, devices).
6. **Play at most a short stretch** of one or two files (default 8 s,
   `SMOKE_PLAY_SECONDS`, capped at 30). No seeking loops, no transcodes.
7. **Prove nothing was written**: the script touches `start.marker` in the
   evidence dir first and ends with
   `find /mnt/thecube/media -newer <evidence>/start.marker -type f`, which
   must print nothing. Note that other tools (a sync job) can also write the
   share: if the list is not empty, stop and report the files; the read-only
   mount (`mounts.json`) shows whether this run could have written them.

`mtime-check.err` lists directories `find` cannot read as your user (other
services' config under the share); the container could not reach them either,
since only `MEDIA_ROOT/SUBFOLDER` is mounted. Report them, do not `sudo`.
Material icons render as their ligature text in the screenshots: the internal
network has no route to the icon font. That is expected, not a bug.

If any rule cannot be met (no `:ro` mount possible, the share is not mounted,
images missing), stop at the safe part and report why. Do not improvise.

Run (needs `mix-server:test` from `make test-image` and
`mix-server-e2e-playwright` from `make verify-e2e`):
```bash
.claude/skills/verify-mix-server/scripts/smoke-real-media.sh /mnt/thecube/media Mixes
```
It logs in (resetting the temporary password), screenshots the root and the
`Mixes` listing, plays the first mp3 for a few seconds, pauses, then tears
down its containers and network and runs the mtime check. Evidence in
`~/mix-server-evidence/smoke-<timestamp>/` (override with `EVIDENCE_DIR`, never
under the media tree): `01-root-listing.png`, `02-folder-listing.png`,
`03-playing.png`, `04-paused.png`, `requests.log` (every API call the browser
made), `played.txt`, `mix-server.log`, `mounts.json`, `playwright.log`,
`report/`, `test-results/` (trace), `mtime-check.txt` (must be empty).
Exit codes: 0 pass, 1 browser run failed, 2 precondition missing,
3 mount not read-only, 4 mtime check not empty.

The developer's own `src/api/MixServer/appsettings.Local.json` (untracked)
points `RootFolder:Children` at `/mnt/thecube/media`; the smoke run does not
read it (the image never contains it, see `.dockerignore`).
