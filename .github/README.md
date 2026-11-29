# GitHub Configuration

GitHub-specific configuration for Mix Server. Agent and contributor
instructions live in [AGENTS.md](../AGENTS.md).

## Environment setup

Every environment gets set up the same way, with `make bootstrap`
(`scripts/bootstrap.sh`). It checks for the .NET 10 SDK and a Node version in
the client's `package.json` `engines` range, creates `data/media/`, copies
`appsettings.Local.json.template` to `appsettings.Local.json` if it is missing,
runs `npm ci` and `ng build` in the client, links the API's `wwwroot` to the
client build output and restores `MixServer.sln`. You can run it again safely.

- **Local machine:** install the .NET 10 SDK, Node 24 (or another version in
  the `engines` range) and ffmpeg, then run `make bootstrap`.
- **Dev container:** `.devcontainer/` builds on `mcr.microsoft.com/dotnet/sdk:10.0`
  and adds ffmpeg, git, make and Node 24. Its `postCreateCommand` runs
  `make bootstrap`, so the container is ready to build and test once it has
  been created.
- **GitHub Copilot coding agent:** `workflows/copilot-setup-steps.yml`
  ([docs](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/customize-the-agent-environment)).
  GitHub runs its single `copilot-setup-steps` job before the agent starts. It
  installs .NET from `global.json` and Node 24 (with an npm cache), installs
  ffmpeg if it is missing, then runs `make bootstrap`. It does not run tests.
  The job also runs on `workflow_dispatch` and on pushes and pull requests
  that change the workflow file, so a broken setup shows up as a failed check.

## Workflows

- `workflows/ci.yml`: runs on pull requests and pushes to `main`.
  - `backend` (required): repo guards, `dotnet format`, a Release build with
    the warning ratchet, the unit and integration tests, and a coverage report.
  - `client` (required): ESLint, Prettier, Vitest with coverage, the
    production build, and `make check-generated-client`.
  - `e2e` (not required): `make verify-e2e`, which runs Playwright against the
    production image.
- `workflows/docker-image.yml` (`build`, not required): builds the multi-arch
  (amd64, arm64) production image and pushes it to Docker Hub
  (`adammbrewer/mix-server`) and GHCR (`ghcr.io/a-m-brewer/mix-server`). It
  pushes only from `main` and from `*.*.*` tags.
- `workflows/copilot-setup-steps.yml`: the Copilot agent setup described
  above.

## Changing tool versions

- .NET: `global.json`. CI and the Copilot setup both read it.
- Node: the `engines` field in `src/clients/mix-server-client/package.json`,
  `node-version` in `copilot-setup-steps.yml`, and the `node` stage in
  `.devcontainer/Dockerfile`. CI's `client` job pins its own Node version.
- After any setup change, run `make bootstrap` locally. The Copilot workflow
  validates itself when you push a change to it.
