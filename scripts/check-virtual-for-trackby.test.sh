#!/usr/bin/env bash
# Tests scripts/check-virtual-for-trackby.sh against throwaway template trees
# in a temp dir. Never touches this repository's templates.

set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/check-virtual-for-trackby.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

APP=src/clients/mix-server-client/src/app
QUEUE=$APP/queue-page/queue-page.component.html
UNTRACKED='<ng-container *cdkVirtualFor="let x of dataSource; let last = last"></ng-container>'
TRACKED='<ng-container *cdkVirtualFor="let x of dataSource; trackBy: trackByKey"></ng-container>'

failures=0

# new_tree <name> <file> <content> [<file> <content>]...: prints the tree root.
new_tree() {
    local root="$WORK/$1"
    shift
    mkdir -p "$root/$APP"
    while (($# > 0)); do
        mkdir -p "$root/$(dirname "$1")"
        printf '%s\n' "$2" > "$root/$1"
        shift 2
    done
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

expect 0 "$(new_tree baseline)"
expect 0 "$(new_tree tracked "$APP/a.html" "$TRACKED")"
expect 0 "$(new_tree tracked-input "$APP/a.html" \
    '<ng-template cdkVirtualFor [cdkVirtualForOf]="items" [cdkVirtualForTrackBy]="trackById"></ng-template>')"
expect 0 "$(new_tree tracked-multiline "$APP/a.html" $'<div>\n  <ng-container\n    *cdkVirtualFor="let x of dataSource;\n      trackBy: trackByKey;\n      let last = last">\n  </ng-container>\n</div>')"
expect 0 "$(new_tree no-virtual-for "$APP/a.html" '<div *ngFor="let x of xs"></div>')"
expect 1 "$(new_tree untracked "$APP/a.html" "$UNTRACKED")" "  $APP/a.html:1"
expect 1 "$(new_tree untracked-multiline "$APP/a.html" $'<div>\n  <p>ok</p>\n  <ng-container\n    *cdkVirtualFor="let x of dataSource;\n      let last = last">\n  </ng-container>\n</div>')" "  $APP/a.html:3"
expect 1 "$(new_tree untracked-second "$APP/a.html" $'<div>\n'"$TRACKED"$'\n</div>\n'"$UNTRACKED")" "  $APP/a.html:4"
expect 1 "$(new_tree untracked-input "$APP/a.html" \
    '<ng-template cdkVirtualFor [cdkVirtualForOf]="items"></ng-template>')" "  $APP/a.html:1"
# The real allow-list is empty: the formerly listed queue page is checked.
expect 1 "$(new_tree queue-untracked "$QUEUE" "$UNTRACKED")" "  $QUEUE:1"
# Ratchet: an allow-listed template may stay untracked, and fails once fixed.
TRACKBY_ALLOWED="$QUEUE" expect 0 "$(new_tree allow-listed "$QUEUE" "$UNTRACKED")"
TRACKBY_ALLOWED="$QUEUE" expect 1 "$(new_tree allow-listed-fixed "$QUEUE" "$TRACKED")" "remove them from ALLOWED" "  $QUEUE"

if ((failures > 0)); then
    echo "check-virtual-for-trackby.test: $failures failure(s)"
    exit 1
fi
echo "check-virtual-for-trackby.test: all passed"
