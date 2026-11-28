#!/usr/bin/env bash
# Ratchets the number of build warnings: reads the output of
# `dotnet build MixServer.sln -tl:off` (a file argument, or stdin) and fails
# when the build failed, or unless MSBuild's "N Warning(s)" summary line
# equals EXPECTED_WARNINGS. The
# build must compile every project (CI's clean build, or --no-incremental):
# up-to-date projects report no compiler warnings.
# Test: scripts/check-build-warnings.test.sh

set -euo pipefail

# When you fix a warning, lower this number in the same change.
EXPECTED_WARNINGS=5
# The self-test overrides the expected count; nothing else should.
EXPECTED_WARNINGS="${CHECK_BUILD_WARNINGS_EXPECTED:-$EXPECTED_WARNINGS}"

log="$(cat "${1:-/dev/stdin}")"
if grep -qE '^Build FAILED\.$|^ *[1-9][0-9]* Error\(s\)$' <<<"$log"; then
    echo "check-build-warnings: the build failed:" >&2
    grep -E ': error [A-Z]+[0-9]+:' <<<"$log" | sed 's/ \[[^]]*\]$//' | sort -u | sed 's/^/  /' >&2 || true
    exit 1
fi
summary="$(grep -E '^ *[0-9]+ Warning\(s\)$' <<<"$log" | tail -n 1 || true)"
if [[ -z "$summary" ]]; then
    echo "check-build-warnings: no 'N Warning(s)' summary in the build output; build with -tl:off and keep the summary." >&2
    exit 1
fi
count="${summary//[!0-9]/}"

if ((count > EXPECTED_WARNINGS)); then
    echo "check-build-warnings: $count build warnings, expected $EXPECTED_WARNINGS; fix the new one(s). All warnings:" >&2
    grep -E ': warning [A-Z]+[0-9]+:' <<<"$log" | sed 's/ \[[^]]*\]$//' | sort -u | sed 's/^/  /' >&2 || true
    exit 1
fi
if ((count < EXPECTED_WARNINGS)); then
    echo "check-build-warnings: $count build warnings, expected $EXPECTED_WARNINGS. Lower EXPECTED_WARNINGS to $count in $0." >&2
    exit 1
fi
echo "check-build-warnings: OK ($count warnings)"
