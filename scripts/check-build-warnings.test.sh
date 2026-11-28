#!/usr/bin/env bash
# Tests scripts/check-build-warnings.sh against synthetic MSBuild output.

set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/check-build-warnings.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

failures=0

# new_log <name> <warning count>: classic-logger output with that many warnings.
new_log() {
    local log="$WORK/$1.log" i
    {
        echo "  MixServer.Domain -> /src/bin/MixServer.Domain.dll"
        for ((i = 1; i <= $2; i++)); do
            echo "/src/A$i.cs(1,1): warning CS9113: Parameter 'logger' is unread. [/src/A.csproj]"
        done
        echo ""
        echo "Build succeeded."
        echo ""
        echo "    $2 Warning(s)"
        echo "    0 Error(s)"
    } > "$log"
    echo "$log"
}

# expect <exit code> <log> <text that must be in the output>...
expect() {
    local want=$1 log=$2 got=0 output text
    shift 2
    output="$(CHECK_BUILD_WARNINGS_EXPECTED=2 "$SCRIPT" "$log" 2>&1)" || got=$?
    if [[ "$got" != "$want" ]]; then
        echo "FAIL $(basename "$log"): exit $got, want $want"
        echo "$output"
        failures=$((failures + 1))
        return
    fi
    for text in "$@"; do
        if ! grep -qF -- "$text" <<<"$output"; then
            echo "FAIL $(basename "$log"): '$text' not in output"
            echo "$output"
            failures=$((failures + 1))
            return
        fi
    done
    echo "ok   $(basename "$log"): exit $got"
}

expect 0 "$(new_log equal 2)" "OK (2 warnings)"
expect 1 "$(new_log more 3)" "3 build warnings, expected 2" "/src/A3.cs(1,1): warning CS9113"
expect 1 "$(new_log fewer 1)" "Lower EXPECTED_WARNINGS to 1"
expect 1 "$(new_log double-digit 12)" "12 build warnings, expected 2"
echo "Build succeeded with 2 warning(s) in 3.0s" > "$WORK/no-summary.log"
expect 1 "$WORK/no-summary.log" "no 'N Warning(s)' summary"
log="$(new_log failed 2)"
sed -i 's/^Build succeeded\./Build FAILED./; s/0 Error(s)/1 Error(s)/' "$log"
echo "/src/B.cs(2,2): error CS1002: ; expected [/src/A.csproj]" >> "$log"
expect 1 "$log" "the build failed" "/src/B.cs(2,2): error CS1002"

if ((failures > 0)); then
    echo "check-build-warnings.test: $failures failure(s)"
    exit 1
fi
echo "check-build-warnings.test: all passed"
