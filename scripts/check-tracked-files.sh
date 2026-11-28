#!/usr/bin/env bash
# Fails when git tracks local runtime data, databases, developer settings or
# media. Checks the index (`git ls-files`) of the repository containing the
# current directory, so staged files count too.
#
# Forbidden: data/**, *.db, *.sqlite, *.sqlite3, *-wal, *-shm, *-journal,
# appsettings.Local.json (any directory), *.mp3 outside tests/**/Fixtures/,
# coverage/** (any directory; make coverage output).
# Test: scripts/check-tracked-files.test.sh

set -euo pipefail

# Tracked files that match a forbidden pattern on purpose. Keep this short.
ALLOWED=(
    # Silent clip shipped with the Angular client (src/assets).
    "src/clients/mix-server-client/src/assets/empty.mp3"
)

cd "$(git rev-parse --show-toplevel)"
shopt -s nocasematch

is_allowed() {
    local file=$1 allowed
    for allowed in "${ALLOWED[@]}"; do
        [[ "$file" == "$allowed" ]] && return 0
    done
    return 1
}

violations=()
while IFS= read -r -d '' file; do
    reason=""
    case "$file" in
        data/*) reason="local data directory" ;;
        *.db | *.sqlite | *.sqlite3 | *-wal | *-shm | *-journal) reason="database file" ;;
        appsettings.Local.json | */appsettings.Local.json) reason="developer settings" ;;
        coverage/* | */coverage/*) reason="coverage report" ;;
        tests/*/Fixtures/*.mp3) ;;
        *.mp3) reason="media file outside tests/**/Fixtures/" ;;
    esac
    if [[ -n "$reason" ]] && ! is_allowed "$file"; then
        violations+=("$file ($reason)")
    fi
done < <(git ls-files -z)

if ((${#violations[@]} > 0)); then
    echo "check-tracked-files: these files must not be tracked by git:" >&2
    printf '  %s\n' "${violations[@]}" >&2
    echo "Remove them with 'git rm --cached <file>' (see AGENTS.md \"Never\")." >&2
    exit 1
fi

echo "check-tracked-files: OK"
