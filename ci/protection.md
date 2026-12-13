# Branch protection for `main` (GitHub)

The spec for `main` here, after Fleet/grokbot-scripts `ci-guard/protection.md`.
Nothing applies it automatically; Adam sets it in the repo settings (a ruleset
or classic branch protection).

- **Required status checks**, strict (branch up to date before merge):
  `backend`, `client` and `e2e`, all jobs in `.github/workflows/ci.yml`, which
  has no paths filter, so they report on every PR, docs-only ones included.
  `ci/guard.py` is the first step of `backend`, so the guard needs no check
  of its own. `build` (`docker-image.yml`) has `paths-ignore` and never
  reports on docs-only PRs, so it can't be required as it is.
- **Require a pull request before merging**; no direct pushes to `main`, no
  force pushes, no deletions.
- **Bots are PR-only**: `marve` and `a-m-brewer-marve` are on no bypass or
  push-allow list. They change `main` only through a PR with green checks.
- **Adam (`a-m-brewer`) keeps admin bypass**: a ruleset with only the
  repository-admin role in its bypass list, or classic protection with
  "Do not allow bypassing the above settings" off. It is for Adam alone.
- **Auto-merge**: "Allow auto-merge" and squash merging on in the repo
  settings, so a PR can merge itself once `backend`, `client` and `e2e` pass.
- **Main is not watched yet**: `main_health.py` reads Forgejo only, so a red
  `main` here opens no `main-red` issue until it gains a GitHub client.
