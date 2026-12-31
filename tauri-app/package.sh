#!/usr/bin/env bash
# Writes the files that `tauri build` produces for the updater, signed with Tauri's own signer.
# Usage: ./package.sh 1.2.3
# Set TAURI_SIGNING_PRIVATE_KEY (and _PASSWORD) and TAURI_PUBLIC_KEY to use your key pair.
set -euo pipefail
cd "$(dirname "$0")"
version="${1:?usage: ./package.sh <version>}"
tauri() { npx --yes @tauri-apps/cli@2.13.1 "$@"; }

rm -rf dist
mkdir dist
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

../scripts/build-mac-app.sh "$version" arm64 Info.plist "$work/Hello.app"
tar -czf "dist/Hello_${version}_aarch64.app.tar.gz" -C "$work" Hello.app
../scripts/build-payload.sh "$version" windows amd64 "dist/Hello_${version}_x64-setup.exe"

if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  tauri signer generate --ci --password "" --write-keys "$work/key" > /dev/null
  TAURI_SIGNING_PRIVATE_KEY="$(cat "$work/key")"
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
  TAURI_PUBLIC_KEY="$(cat "$work/key.pub")"
fi
export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
printf '%s\n' "${TAURI_PUBLIC_KEY:?set it to the public half of TAURI_SIGNING_PRIVATE_KEY}" > dist/public-key.txt

for file in dist/Hello_*; do
  tauri signer sign "$file" > /dev/null
done
ls -l dist
