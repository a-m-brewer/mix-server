#!/usr/bin/env bash
# e2e guards, below the given repository root (default: the repository
# containing the current directory):
# - the mcr.microsoft.com/playwright tag in e2e/Dockerfile is v<version>-<distro>
#   with <version> equal to the exact @playwright/test version pinned in
#   e2e/package.json and locked in e2e/package-lock.json (the browsers in the
#   image must match the library);
# - no waitForTimeout (page.waitForTimeout, frame.waitForTimeout, ...) in
#   e2e/tests: wait on observable state instead.
# Test: scripts/check-e2e.test.sh

set -euo pipefail

cd "${1:-$(git rev-parse --show-toplevel)}"

errors=()

image="$(sed -n 's|^FROM mcr\.microsoft\.com/playwright:v\([^ ]*\)-[a-z]*\( .*\)\{0,1\}$|\1|p' e2e/Dockerfile)"
pinned="$(sed -n 's|^ *"@playwright/test": "\([^"]*\)".*|\1|p' e2e/package.json)"
# The version line follows the "node_modules/@playwright/test" key.
locked="$(sed -n '\|"node_modules/@playwright/test": {|,/}/s|^ *"version": "\([^"]*\)".*|\1|p' e2e/package-lock.json)"

if [[ -z "$image" ]]; then
    errors+=("e2e/Dockerfile: no 'FROM mcr.microsoft.com/playwright:v<version>-<distro>' line")
fi
if [[ ! "$pinned" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    errors+=("e2e/package.json: @playwright/test must be pinned to an exact version, got '${pinned}'")
fi
if [[ -n "$image" && "$image" != "$pinned" ]]; then
    errors+=("e2e/Dockerfile uses playwright:v$image but e2e/package.json pins @playwright/test $pinned: bump both together")
fi
if [[ "$locked" != "$pinned" ]]; then
    errors+=("e2e/package-lock.json locks @playwright/test '${locked}' but e2e/package.json pins $pinned: run npm install in e2e/")
fi

while IFS= read -r match; do
    errors+=("$match: waitForTimeout; wait on observable state (expect, expect.poll) instead")
done < <(grep -rnE 'waitForTimeout' e2e/tests || true)

if ((${#errors[@]} > 0)); then
    echo "check-e2e:" >&2
    printf '  %s\n' "${errors[@]}" >&2
    exit 1
fi
echo "check-e2e: OK (Playwright $pinned)"
