#!/usr/bin/env bash
# Tests scripts/check-root-services.sh against throwaway copies of the client's
# src/app in a temp dir. Never touches this repository's client.

set -euo pipefail

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$SCRIPTS/check-root-services.sh"
REPO="$(dirname "$SCRIPTS")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

failures=0
CLIENT=src/clients/mix-server-client
SPEC=$CLIENT/src/app/services/root-services-injection.spec.ts

# new_tree <name>: a copy of this repository's client src/app.
new_tree() {
    local root="$WORK/$1"
    mkdir -p "$root/$CLIENT/src"
    cp -r "$REPO/$CLIENT/src/app" "$root/$CLIENT/src/app"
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

expect 0 "$(new_tree current)" "check-root-services: OK"

root="$(new_tree new-service)"
printf "@Injectable({\n  providedIn: 'root'\n})\nexport class ProbeService {}\n" > "$root/$CLIENT/src/app/services/probe.service.ts"
expect 1 "$root" "ProbeService is providedIn: 'root' but not in rootServices"

root="$(new_tree unlisted)"
sed -i '/^const rootServices/,/^};/{/^  LoggingService,$/d}' "$root/$SPEC"
expect 1 "$root" "LoggingService is providedIn: 'root' but not in rootServices"

root="$(new_tree stale)"
sed -i '/^const rootServices/a\  NotAServiceAnyMore,' "$root/$SPEC"
expect 1 "$root" "NotAServiceAnyMore is in rootServices"

root="$(new_tree generated-and-specs-ignored)"
printf "@Injectable({providedIn: 'root'})\nexport class GeneratedProbe {}\n" >> "$root/$CLIENT/src/app/generated-clients/mix-server-clients.ts"
printf "@Injectable({providedIn: 'root'})\nexport class SpecProbe {}\n" > "$root/$CLIENT/src/app/services/probe.spec.ts"
expect 0 "$root"

if ((failures > 0)); then
    echo "check-root-services.test: $failures failure(s)"
    exit 1
fi
echo "check-root-services.test: all passed"
