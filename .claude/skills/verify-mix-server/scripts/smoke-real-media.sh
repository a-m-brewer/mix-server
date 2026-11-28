#!/usr/bin/env bash
# Tier 4 of the verify-mix-server skill: a READ-ONLY smoke run of the production
# image against real media. Not part of CI.
#
#   .claude/skills/verify-mix-server/scripts/smoke-real-media.sh [MEDIA_ROOT] [SUBFOLDER]
#
# Defaults: MEDIA_ROOT=/mnt/thecube/media, SUBFOLDER=Mixes. Only MEDIA_ROOT/SUBFOLDER is
# bind-mounted, read-only, into the server container; DB, cache and /tmp are tmpfs;
# both containers sit on an --internal Docker network with no published port;
# the admin password and JWT signing key are random per run. Evidence goes to
# $EVIDENCE_DIR (default ~/mix-server-evidence/smoke-<timestamp>) and is never
# deleted. Requires the images built by `make test-image` (mix-server:test) and
# `make verify-e2e` (mix-server-e2e-playwright). Exits non-zero if the browser
# run fails, if the UI tried a forbidden endpoint, or if any file under
# MEDIA_ROOT has an mtime newer than the start marker.
set -euo pipefail

MEDIA_ROOT=${1:-/mnt/thecube/media}
SUBFOLDER=${2:-Mixes}
SERVER_IMAGE=${SERVER_IMAGE:-mix-server:test}
RUNNER_IMAGE=${RUNNER_IMAGE:-mix-server-e2e-playwright}
STAMP=$(date +%Y%m%d-%H%M%S)
EVIDENCE_DIR=${EVIDENCE_DIR:-$HOME/mix-server-evidence/smoke-$STAMP}
NAME=mix-smoke-$STAMP
SKILL_DIR=$(cd "$(dirname "$0")/.." && pwd)
REPO_ROOT=$(git -C "$SKILL_DIR" rev-parse --show-toplevel)

[[ -d "$MEDIA_ROOT/$SUBFOLDER" ]] || { echo "smoke: $MEDIA_ROOT/$SUBFOLDER is not a directory" >&2; exit 2; }
for image in "$SERVER_IMAGE" "$RUNNER_IMAGE"; do
    docker image inspect "$image" > /dev/null 2>&1 || { echo "smoke: image $image missing (make test-image / make verify-e2e)" >&2; exit 2; }
done
case "$EVIDENCE_DIR" in "$MEDIA_ROOT"*) echo "smoke: evidence must not live under $MEDIA_ROOT" >&2; exit 2 ;; esac

mkdir -p "$EVIDENCE_DIR"
# The marker lives in the evidence dir (local disk), never in the media tree.
touch "$EVIDENCE_DIR/start.marker"
echo "smoke: evidence in $EVIDENCE_DIR"

cleanup() {
    # Only what this run created, by its unique name. Evidence stays.
    docker logs "$NAME-server" > "$EVIDENCE_DIR/mix-server.log" 2>&1 || true
    docker rm -f "$NAME-server" "$NAME-runner" > /dev/null 2>&1 || true
    docker network rm "$NAME" > /dev/null 2>&1 || true
}
trap cleanup EXIT

temporary_password="Tmp-$(openssl rand -hex 12)-A1!"
password="Smoke-$(openssl rand -hex 12)-B2!"

docker network create --internal "$NAME" > /dev/null
docker run -d --name "$NAME-server" --network "$NAME" --network-alias mix-server \
    --mount "type=bind,source=$MEDIA_ROOT/$SUBFOLDER,target=/media/$SUBFOLDER,readonly" \
    --tmpfs /data --tmpfs /cache --tmpfs /tmp \
    -e DOTNET_ENVIRONMENT=Production \
    -e ASPNETCORE_URLS=http://+:5225 \
    -e MIX_SERVER_HostSettings__ValidUrls=http://mix-server:5225 \
    -e "MIX_SERVER_RootFolder__Children=/media/$SUBFOLDER" \
    -e "MIX_SERVER_Jwt__SecurityKey=$(openssl rand -hex 32)" \
    -e MIX_SERVER_InitialUser__Username=smoke-admin \
    -e "MIX_SERVER_InitialUser__TemporaryPassword=$temporary_password" \
    "$SERVER_IMAGE" > /dev/null

# Proof the media mount is read-only, as Docker sees it.
docker inspect "$NAME-server" --format '{{json .Mounts}}' > "$EVIDENCE_DIR/mounts.json"
grep -q '"RW":false' "$EVIDENCE_DIR/mounts.json" || { echo "smoke: media mount is not read-only, aborting" >&2; exit 3; }

status=0
docker run --name "$NAME-runner" --network "$NAME" --user "$(id -u):$(id -g)" \
    -e HOME=/tmp -e E2E_BASE_URL=http://mix-server:5225 \
    -e SMOKE_USERNAME=smoke-admin \
    -e "SMOKE_TEMPORARY_PASSWORD=$temporary_password" \
    -e "SMOKE_PASSWORD=$password" \
    -e "SMOKE_ROOT_NAME=$SUBFOLDER" \
    -e "SMOKE_PLAY_SECONDS=${SMOKE_PLAY_SECONDS:-8}" \
    -v "$SKILL_DIR/scripts/smoke:/e2e/smoke:ro" \
    -v "$REPO_ROOT/e2e/tests/helpers.ts:/e2e/tests/helpers.ts:ro" \
    -v "$EVIDENCE_DIR:/e2e/smoke-output" \
    "$RUNNER_IMAGE" \
    sh -c 'for i in $(seq 120); do node -e "fetch(\"http://mix-server:5225\").then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && break; sleep 1; done; ./node_modules/.bin/playwright test -c smoke/playwright.smoke.config.ts' \
    2>&1 | tee "$EVIDENCE_DIR/playwright.log" || status=$?

cleanup
trap - EXIT

# Nothing under the media tree may have been modified since the marker.
find "$MEDIA_ROOT" -newer "$EVIDENCE_DIR/start.marker" -type f > "$EVIDENCE_DIR/mtime-check.txt" 2> "$EVIDENCE_DIR/mtime-check.err" || true
if [[ -s "$EVIDENCE_DIR/mtime-check.txt" ]]; then
    echo "smoke: FILES MODIFIED under $MEDIA_ROOT since the run started (see mtime-check.txt):" >&2
    head -20 "$EVIDENCE_DIR/mtime-check.txt" >&2
    status=4
else
    echo "smoke: mtime check empty: nothing under $MEDIA_ROOT was modified"
fi

echo "smoke: exit $status, evidence in $EVIDENCE_DIR"
exit "$status"
