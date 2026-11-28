#!/usr/bin/env bash
# Read-only health check of a running mix-server before you drive it.
#
#   .claude/skills/verify-mix-server/scripts/doctor.sh                      # host run: http://localhost:5225
#   .claude/skills/verify-mix-server/scripts/doctor.sh --container <name>   # a container started from mix-server:test
#
# Checks: (1) right build: the running binary/image is newer than every API and
# client source file in this checkout; (2) the port is owned by us: the listener
# is a dotnet process started from this checkout (host) or the named container is
# running the image you built; (3) auth works: / serves the Angular app and
# /api/node without a token is 401. Sends only GET requests, writes nothing.
set -uo pipefail

REPO_ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
URL=${URL:-http://localhost:5225}
CONTAINER=""
[[ "${1:-}" == "--container" ]] && CONTAINER=${2:?container name}
fail=0
ok() { echo "doctor: OK   $*"; }
bad() { echo "doctor: FAIL $*" >&2; fail=1; }

newest_source=$(cd "$REPO_ROOT" && git ls-files -z src/api src/clients/mix-server-client/src | xargs -0 stat -c %Y 2>/dev/null | sort -n | tail -1)

if [[ -n "$CONTAINER" ]]; then
    image=$(docker inspect "$CONTAINER" --format '{{.Image}}' 2>/dev/null) || { bad "container $CONTAINER not found"; exit 1; }
    built=$(date -d "$(docker image inspect "$image" --format '{{.Created}}')" +%s)
    [[ "$built" -ge "$newest_source" ]] && ok "image $image is newer than the sources" || bad "image $image is older than the sources: rebuild (make test-image)"
    [[ "$(docker inspect "$CONTAINER" --format '{{.State.Running}}')" == "true" ]] && ok "container $CONTAINER is running" || bad "container $CONTAINER is not running"
    # Probe from inside the container's network namespace (no published port needed).
    probe() { docker run --rm --network "container:$CONTAINER" curlimages/curl:8.11.1 -s -o /dev/null -w '%{http_code}' "http://localhost:5225$1"; }
else
    dll="$REPO_ROOT/src/api/MixServer/bin/Debug/net10.0/MixServer.dll"
    [[ -f "$dll" && $(stat -c %Y "$dll") -ge "$newest_source" ]] && ok "$dll is newer than the sources" || bad "$dll is missing or older than the sources: rebuild (dotnet build MixServer.sln)"
    port=${URL##*:}; port=${port%%/*}
    pid=$(ss -ltnpH "sport = :$port" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)
    if [[ -z "$pid" ]]; then
        bad "nothing of ours listens on :$port (or ss cannot see the owner)"
    elif [[ "$(readlink "/proc/$pid/cwd")" == "$REPO_ROOT"* ]] || tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q "$REPO_ROOT"; then
        ok "port $port is owned by pid $pid from this checkout"
    else
        bad "port $port is owned by pid $pid ($(tr '\0' ' ' < "/proc/$pid/cmdline")), not this checkout"
    fi
    probe() { curl -s -o /dev/null -w '%{http_code}' "$URL$1"; }
fi

[[ "$(probe /)" == "200" ]] && ok "/ serves the app" || bad "/ did not return 200"
[[ "$(probe /api/node)" == "401" ]] && ok "/api/node without a token is 401 (auth enforced)" || bad "/api/node without a token was not 401"

exit "$fail"
