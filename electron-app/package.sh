#!/usr/bin/env bash
# Writes the .zip, .exe and .blockmap files that electron-builder produces.
# Usage: npm ci && ./package.sh 1.2.3
set -euo pipefail
cd "$(dirname "$0")"
version="${1:?usage: ./package.sh <version>}"
app_builder="$(node -p 'require("app-builder-bin").appBuilderPath')"
chmod +x "$app_builder"

rm -rf dist
mkdir dist
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

../scripts/build-mac-app.sh "$version" arm64 Info.plist "$work/Hello.app"
(cd "$work" && zip -qry "$OLDPWD/dist/hello-electron-$version-mac-arm64.zip" Hello.app)
../scripts/build-payload.sh "$version" windows amd64 "dist/hello-electron-$version-win-x64.exe"

for file in dist/hello-electron-*; do
  "$app_builder" blockmap --input "$file" --output "$file.blockmap" > /dev/null
done
ls -l dist
