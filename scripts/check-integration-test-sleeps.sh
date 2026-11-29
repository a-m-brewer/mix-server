#!/usr/bin/env bash
# No Task.Delay or Thread.Sleep in tests/MixServer.IntegrationTests: await the
# SignalRDevice event queue, or AssertNoEventAsync (a barrier) for "no event",
# instead of sleeping. Takes the repository root (default: the repository
# containing the current directory). Comment lines are ignored.
# Test: scripts/check-integration-test-sleeps.test.sh

set -euo pipefail

cd "${1:-$(git rev-parse --show-toplevel)}"

# Allowed uses: "<file> <exact count> <reason>". The list may only shrink: a
# file with more uses fails, and so does one with fewer (remove or lower it).
ALLOWED=(
    "tests/MixServer.IntegrationTests/StreamingTests.cs 1 WaitForTranscodeCompletedAsync polls the transcode status with a 60s deadline"
)

declare -A allowed=()
for entry in "${ALLOWED[@]}"; do
    read -r file count _ <<<"$entry"
    allowed["$file"]=$count
done

declare -A found=()
matches="$(grep -rnE --include='*.cs' '\b(Task\.Delay|Thread\.Sleep)\b' tests/MixServer.IntegrationTests \
    | grep -vE '^[^:]+:[0-9]+:[[:space:]]*//' || true)"
while IFS= read -r match; do
    [[ -z "$match" ]] && continue
    file="${match%%:*}"
    found["$file"]=$((${found["$file"]:-0} + 1))
done <<<"$matches"

errors=()
for file in "${!found[@]}"; do
    want="${allowed["$file"]:-0}"
    if ((found["$file"] > want)); then
        while IFS= read -r match; do
            errors+=("$match: sleep in an integration test; await a SignalRDevice event or use AssertNoEventAsync")
        done < <(grep -F "$file:" <<<"$matches")
    fi
done
for file in "${!allowed[@]}"; do
    if ((${found["$file"]:-0} < allowed["$file"])); then
        errors+=("$file: allowed ${allowed["$file"]} sleep(s) but has ${found["$file"]:-0}: lower or remove its entry in ALLOWED in scripts/check-integration-test-sleeps.sh")
    fi
done

if ((${#errors[@]} > 0)); then
    echo "check-integration-test-sleeps:" >&2
    printf '  %s\n' "${errors[@]}" >&2
    exit 1
fi
echo "check-integration-test-sleeps: OK"
