#!/usr/bin/env bash
# Assembles a minimal .app around the Go payload.
# Usage: scripts/build-mac-app.sh <version> <goarch> <Info.plist template> <output.app>
set -euo pipefail
version="$1" goarch="$2" plist="$3" app="$4"
mkdir -p "$app/Contents/MacOS"
sed "s/{version}/$version/g" "$plist" > "$app/Contents/Info.plist"
"$(dirname "$0")/build-payload.sh" "$version" darwin "$goarch" "$app/Contents/MacOS/hello"
