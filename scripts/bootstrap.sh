#!/bin/bash
# Host bootstrap for Mix Server development (bash equivalent of dev-setup.ps1).
# Idempotent: safe to re-run. Never overwrites an existing appsettings.Local.json.

set -euo pipefail

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
REPO_ROOT="$( cd "$SCRIPT_DIR/.." && pwd )"
DOTNET_VERSION="net10.0"
CLIENT_DIR="$REPO_ROOT/src/clients/mix-server-client"
API_DIR="$REPO_ROOT/src/api/MixServer"
CLIENT_DIST="$CLIENT_DIR/dist/mix-server-client/browser"
API_DEBUG_BIN="$API_DIR/bin/Debug/$DOTNET_VERSION"

cd "$REPO_ROOT"

echo "=== Step 1: Checking prerequisites ==="
command -v dotnet >/dev/null || { echo "  [✗] dotnet not found. Install the .NET 10 SDK."; exit 1; }
dotnet_version="$(dotnet --version)"
case "$dotnet_version" in
    10.*) echo "  [✓] .NET SDK $dotnet_version" ;;
    *) echo "  [✗] .NET SDK $dotnet_version found; 10.x is required."; exit 1 ;;
esac

command -v node >/dev/null || { echo "  [✗] node not found. Install Node.js."; exit 1; }
# Minimal check for engines ranges of the form "^X.Y.Z || >=X.Y.Z".
node -e '
    const range = require(process.argv[1]).engines.node;
    const v = process.versions.node.split(".").map(Number);
    const ge = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    const ok = range.split("||").some(part => {
        part = part.trim();
        const m = part.match(/^(\^|>=)(\d+)\.(\d+)\.(\d+)$/);
        if (!m) throw new Error("Unsupported engines range: " + part);
        const min = m.slice(2).map(Number);
        return ge(v, min) >= 0 && (m[1] === ">=" || v[0] === min[0]);
    });
    console.log("  [" + (ok ? "✓" : "✗") + "] Node.js " + process.version + " (requires " + range + ")");
    process.exit(ok ? 0 : 1);
' "$CLIENT_DIR/package.json"

command -v npm >/dev/null || { echo "  [✗] npm not found."; exit 1; }
echo "  [✓] npm $(npm --version)"

command -v ffmpeg >/dev/null || echo "  [!] ffmpeg not found (optional, needed for transcoding)."
command -v pwsh >/dev/null || echo "  [!] pwsh not found (optional, needed for scripts/*.ps1 such as API client regeneration)."

echo "=== Step 2: Creating data directory ==="
mkdir -p "$REPO_ROOT/data/media"

echo "=== Step 3: Configuring appsettings.Local.json ==="
if [ -e "$API_DIR/appsettings.Local.json" ]; then
    echo "  [✓] appsettings.Local.json already exists (left unchanged)"
else
    cp "$API_DIR/appsettings.Local.json.template" "$API_DIR/appsettings.Local.json"
    echo "  [✓] Created appsettings.Local.json from template"
fi

echo "=== Step 4: Installing Angular dependencies ==="
(cd "$CLIENT_DIR" && npm ci)

echo "=== Step 5: Building Angular client ==="
(cd "$CLIENT_DIR" && npx ng build)

echo "=== Step 6: Linking wwwroot to Angular build output ==="
mkdir -p "$CLIENT_DIST" "$API_DEBUG_BIN"
if [ -d "$API_DEBUG_BIN/wwwroot" ] && [ ! -L "$API_DEBUG_BIN/wwwroot" ]; then
    rm -rf "$API_DEBUG_BIN/wwwroot"
fi
ln -sfn "$CLIENT_DIST" "$API_DEBUG_BIN/wwwroot"
echo "  [✓] wwwroot => $CLIENT_DIST"

echo "=== Step 7: Restoring .NET dependencies ==="
dotnet restore MixServer.sln

echo ""
echo "=== Bootstrap complete. Next steps ==="
echo "  Build:     dotnet build MixServer.sln"
echo "  Run API:   dotnet run --project src/api/MixServer/MixServer.csproj   (http://localhost:5225)"
echo "  Live dev:  dotnet watch --project src/api/MixServer/MixServer.csproj"
echo "             cd src/clients/mix-server-client && npx ng serve          (http://localhost:4200)"
echo "  Checks:    make test-unit   (and make test-image after Dockerfile changes)"
