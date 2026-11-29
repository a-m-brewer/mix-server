#!/usr/bin/env bash
# Tests scripts/check-integration-test-sleeps.sh against throwaway copies of
# tests/MixServer.IntegrationTests in a temp dir. Never touches this repository.

set -euo pipefail

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$SCRIPTS/check-integration-test-sleeps.sh"
REPO="$(dirname "$SCRIPTS")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

failures=0
TESTS=tests/MixServer.IntegrationTests

# new_tree <name>: a copy of this repository's integration test sources.
new_tree() {
    local root="$WORK/$1"
    mkdir -p "$root/tests"
    (cd "$REPO" && find "$TESTS" -name '*.cs' -not -path '*/bin/*' -not -path '*/obj/*' -exec cp --parents {} "$root" \;)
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

expect 0 "$(new_tree current)" "check-integration-test-sleeps: OK"

root="$(new_tree task-delay)"
printf 'class Probe { async Task X() { await Task.Delay(500); } }\n' > "$root/$TESTS/Probe.cs"
expect 1 "$root" "$TESTS/Probe.cs:1:" "sleep in an integration test"

root="$(new_tree thread-sleep)"
mkdir -p "$root/$TESTS/Nested"
printf 'class Probe {\n    void X() => System.Threading.Thread.Sleep(10);\n}\n' > "$root/$TESTS/Nested/Probe.cs"
expect 1 "$root" "$TESTS/Nested/Probe.cs:2:"

root="$(new_tree over-allowance)"
printf '        await Task.Delay(1);\n' >> "$root/$TESTS/StreamingTests.cs"
expect 1 "$root" "$TESTS/StreamingTests.cs:"

root="$(new_tree stale-allowance)"
sed -i 's/await Task\.Delay(/await Task.Yield(/' "$root/$TESTS/StreamingTests.cs"
expect 1 "$root" "allowed 1 sleep(s) but has 0"

root="$(new_tree comment-ignored)"
printf '// Never Task.Delay or Thread.Sleep here.\n' > "$root/$TESTS/Comment.cs"
expect 0 "$root"

if ((failures > 0)); then
    echo "check-integration-test-sleeps.test: $failures failure(s)"
    exit 1
fi
echo "check-integration-test-sleeps.test: all passed"
