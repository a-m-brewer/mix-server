#!/usr/bin/env bash
# Every @Injectable({providedIn: 'root'}) class in the Angular client (outside
# the generated API client) is listed in rootServices in
# src/app/services/root-services-injection.spec.ts, which injects each one to
# catch dependency loops (NG0200); the list holds nothing else. Vitest under
# the Angular builder cannot glob imports, so the list is static and this
# keeps it complete. Takes the repository root (default: the repository
# containing the current directory).
# Test: scripts/check-root-services.test.sh

set -euo pipefail
export LC_ALL=C

cd "${1:-$(git rev-parse --show-toplevel)}/src/clients/mix-server-client"

spec=src/app/services/root-services-injection.spec.ts

# The first `export class` after each providedIn: 'root'.
declared="$(grep -rl --include='*.ts' --exclude='*.spec.ts' "providedIn: 'root'" src/app \
    | grep -v '^src/app/generated-clients/' \
    | xargs awk '/providedIn: .root./ { root = 1 } root && match($0, /export (abstract )?class [A-Za-z0-9_]+/) { n = split(substr($0, RSTART, RLENGTH), w, " "); print w[n]; root = 0 }' \
    | sort -u)"
listed="$(sed -n '/^const rootServices/,/^};/{s/^ *\([A-Za-z0-9_]*\),\{0,1\}$/\1/p}' "$spec" | sed '/^$/d' | sort -u)"

errors=()
while IFS= read -r name; do
    [[ -n "$name" ]] && errors+=("$name is providedIn: 'root' but not in rootServices in $spec")
done < <(comm -23 <(echo "$declared") <(echo "$listed"))
while IFS= read -r name; do
    [[ -n "$name" ]] && errors+=("$name is in rootServices in $spec but not an @Injectable({providedIn: 'root'}) class")
done < <(comm -13 <(echo "$declared") <(echo "$listed"))

if ((${#errors[@]} > 0)); then
    echo "check-root-services:" >&2
    printf '  %s\n' "${errors[@]}" >&2
    exit 1
fi
echo "check-root-services: OK ($(wc -l <<<"$declared") root services)"
