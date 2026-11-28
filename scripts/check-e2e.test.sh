#!/usr/bin/env bash
# Tests scripts/check-e2e.sh against throwaway copies of e2e/ in a temp dir.
# Never touches this repository's e2e/ folder.

set -euo pipefail

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$SCRIPTS/check-e2e.sh"
REPO="$(dirname "$SCRIPTS")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

failures=0

# new_tree <name>: a copy of this repository's e2e config and specs.
new_tree() {
    local root="$WORK/$1"
    mkdir -p "$root/e2e"
    cp "$REPO/e2e/Dockerfile" "$REPO/e2e/package.json" "$REPO/e2e/package-lock.json" "$root/e2e/"
    cp -r "$REPO/e2e/tests" "$root/e2e/tests"
    echo "$root"
}

# expect <exit code> <root> <text that must be in the output>...
expect() {
    local want=$1 root=$2 got=0 output text
    shift 2
    output="$("$SCRIPT" "$root" 2>&1)" || got=$?
    if [[ "$got" != "$want" ]]; then
        echo "FAIL $(basename "$root"): exit $got, want $want"
        echo "$output"
        failures=$((failures + 1))
        return
    fi
    for text in "$@"; do
        if ! grep -qF -- "$text" <<<"$output"; then
            echo "FAIL $(basename "$root"): '$text' not in output"
            echo "$output"
            failures=$((failures + 1))
            return
        fi
    done
    echo "ok   $(basename "$root"): exit $got"
}

expect 0 "$(new_tree current)"

root="$(new_tree image-tag)"
sed -i 's|^FROM mcr.microsoft.com/playwright:v[^-]*-|FROM mcr.microsoft.com/playwright:v0.0.1-|' "$root/e2e/Dockerfile"
expect 1 "$root" "uses playwright:v0.0.1 but"

root="$(new_tree no-image)"
sed -i 's|^FROM mcr.microsoft.com/playwright:.*|FROM node:22|' "$root/e2e/Dockerfile"
expect 1 "$root" "no 'FROM mcr.microsoft.com/playwright"

root="$(new_tree package-range)"
sed -i 's|"@playwright/test": "|"@playwright/test": "^|' "$root/e2e/package.json"
expect 1 "$root" "must be pinned to an exact version"

root="$(new_tree package-bump)"
sed -i 's|"@playwright/test": "[^"]*"|"@playwright/test": "0.0.1"|' "$root/e2e/package.json"
expect 1 "$root" "pins @playwright/test 0.0.1"

root="$(new_tree lock-stale)"
sed -i '\|"node_modules/@playwright/test": {|,/}/s|"version": "[^"]*"|"version": "0.0.1"|' "$root/e2e/package-lock.json"
expect 1 "$root" "locks @playwright/test '0.0.1'"

root="$(new_tree wait-for-timeout)"
printf 'await page.waitForTimeout(500);\n' >> "$root/e2e/tests/playback.spec.ts"
expect 1 "$root" "e2e/tests/playback.spec.ts:" "waitForTimeout"

root="$(new_tree wait-for-timeout-alias)"
mkdir -p "$root/e2e/tests/nested"
printf 'const { waitForTimeout } = page;\nawait frame.waitForTimeout(1);\n' > "$root/e2e/tests/nested/alias.ts"
expect 1 "$root" "e2e/tests/nested/alias.ts:1:" "e2e/tests/nested/alias.ts:2:"

if ((failures > 0)); then
    echo "check-e2e.test: $failures failure(s)"
    exit 1
fi
echo "check-e2e.test: all passed"
