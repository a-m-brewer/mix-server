#!/usr/bin/env bash
# Tests scripts/check-tracked-files.sh against throwaway git repositories in a
# temp dir. Never touches this repository's index.

set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/check-tracked-files.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

failures=0

# new_repo <name> <file>...: a fresh repo with the given files staged.
new_repo() {
    local repo="$WORK/$1" file
    shift
    git init -q "$repo"
    for file in "$@"; do
        mkdir -p "$repo/$(dirname "$file")"
        echo x > "$repo/$file"
    done
    if (($# > 0)); then
        git -C "$repo" add -- "$@"
    fi
    echo "$repo"
}

# expect <exit code> <repo> <file that must be listed>...
expect() {
    local want=$1 repo=$2 got=0 output file
    shift 2
    output="$(cd "$repo" && "$SCRIPT" 2>&1)" || got=$?
    if [[ "$got" != "$want" ]]; then
        echo "FAIL $(basename "$repo"): exit $got, want $want"
        echo "$output"
        failures=$((failures + 1))
        return
    fi
    for file in "$@"; do
        if ! grep -qF "  $file (" <<<"$output"; then
            echo "FAIL $(basename "$repo"): '$file' not listed"
            echo "$output"
            failures=$((failures + 1))
            return
        fi
    done
    echo "ok   $(basename "$repo"): exit $got"
}

forbidden=(
    data/media/mix.mp3
    data/.gitkeep
    mix-server.db
    src/api/MixServer.Infrastructure/mix-server.db
    data.sqlite
    nested/cache.sqlite3
    mix-server.db-wal
    mix-server.db-shm
    mix-server.db-journal
    src/api/MixServer/appsettings.Local.json
    appsettings.Local.json
    src/media/mix.mp3
    tests/MixServer.UnitTests/mix.MP3
    coverage/backend/report.cobertura.xml
    src/clients/mix-server-client/coverage/mix-server-client/lcov.info
)
allowed=(
    src/api/MixServer/appsettings.Local.json.template
    src/api/MixServer/appsettings.json
    tests/MixServer.UnitTests/Fixtures/plain.mp3
    tests/MixServer.IntegrationTests/Sub/Fixtures/tagged.mp3
    src/clients/mix-server-client/src/assets/empty.mp3
    docs/database.md
    tests/CodeCoverage.config
    scripts/coverage-summary.py
)

expect 1 "$(new_repo violations "${forbidden[@]}" "${allowed[@]}")" "${forbidden[@]}"
expect 0 "$(new_repo allowed "${allowed[@]}")"
expect 0 "$(new_repo empty)"
for file in "${forbidden[@]}"; do
    expect 1 "$(new_repo "single-$(echo "$file" | tr '/.' '__')" "$file")" "$file"
done

if ((failures > 0)); then
    echo "check-tracked-files.test: $failures failure(s)"
    exit 1
fi
echo "check-tracked-files.test: all passed"
