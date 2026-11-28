#!/usr/bin/env bash
# Fails when an Angular template's cdkVirtualFor has no trackBy: without one,
# the virtual scroll viewport re-creates every row whenever the data source
# emits. Scans src/**/*.html of the client below the given repository root
# (default: the repository containing the current directory). Handles
# directives split over several lines; a tag counts as tracked when it has
# `trackBy:` (in *cdkVirtualFor) or a cdkVirtualForTrackBy input.
# Test: scripts/check-virtual-for-trackby.test.sh

set -euo pipefail

# Templates with an untracked cdkVirtualFor today. This list may only shrink:
# the check fails when a listed file is fixed, so remove it from here then.
ALLOWED=(
    # Rows are sessions keyed by session id; needs a trackBy in HistoryPageComponent.
    "src/clients/mix-server-client/src/app/history-page/history-page.component.html"
    # Rows are queue items keyed by id; needs a trackBy in QueuePageComponent.
    "src/clients/mix-server-client/src/app/queue-page/queue-page.component.html"
)

cd "${1:-$(git rev-parse --show-toplevel)}"
CLIENT_SRC="src/clients/mix-server-client/src"

is_allowed() {
    local file=$1 allowed
    for allowed in "${ALLOWED[@]}"; do
        [[ "$file" == "$allowed" ]] && return 0
    done
    return 1
}

# untracked <file>: prints "<line>" for each tag with cdkVirtualFor but no trackBy.
untracked() {
    awk '{ s = s $0 "\n" }
        END {
            offset = 0
            while (match(s, /<[A-Za-z][^>]*cdkVirtualFor[^>]*>/)) {
                tag = substr(s, RSTART, RLENGTH)
                head = substr(s, 1, RSTART - 1)
                start = offset + gsub(/\n/, "\n", head) + 1
                if (tag !~ /trackBy[ \t\n]*:/ && tag !~ /cdkVirtualForTrackBy/) {
                    print start
                }
                offset = start - 1 + gsub(/\n/, "\n", tag)
                s = substr(s, RSTART + RLENGTH)
            }
        }' "$1"
}

violations=()
fixed=()
while IFS= read -r -d '' file; do
    lines="$(untracked "$file")"
    if is_allowed "$file"; then
        [[ -z "$lines" ]] && fixed+=("$file")
    elif [[ -n "$lines" ]]; then
        while IFS= read -r line; do
            violations+=("$file:$line")
        done <<<"$lines"
    fi
done < <(find "$CLIENT_SRC" -name '*.html' -print0 2>/dev/null | sort -z)

status=0
if ((${#violations[@]} > 0)); then
    echo "check-virtual-for-trackby: cdkVirtualFor without a trackBy:" >&2
    printf '  %s\n' "${violations[@]}" >&2
    echo "Add 'trackBy: <fn>' to the directive (see file-explorer.component.html)." >&2
    status=1
fi
if ((${#fixed[@]} > 0)); then
    echo "check-virtual-for-trackby: these allow-listed templates are fixed; remove them from ALLOWED in $0:" >&2
    printf '  %s\n' "${fixed[@]}" >&2
    status=1
fi
((status == 0)) && echo "check-virtual-for-trackby: OK"
exit $status
