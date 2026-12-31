#!/usr/bin/env bash
# Builds a zipped .app and signs it with Sparkle's sign_update. Needs macOS.
# Usage: ./package.sh 1.2.3
# Set SPARKLE_PRIVATE_KEY to use the key that `generate_keys -x` exports.
set -euo pipefail
cd "$(dirname "$0")"
version="${1:?usage: ./package.sh <version>}"
sparkle_version=2.11.2
sparkle_sha256=5bf1bedbee125ed4de7fa2499969976ba5bd8e2a5bd0c2e3a6ad8757178ac528

rm -rf dist
mkdir dist
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -fsSL -o "$work/sparkle.tar.xz" \
  "https://github.com/sparkle-project/Sparkle/releases/download/$sparkle_version/Sparkle-$sparkle_version.tar.xz"
echo "$sparkle_sha256  $work/sparkle.tar.xz" | shasum -a 256 --check --quiet
mkdir "$work/sparkle"
tar -xf "$work/sparkle.tar.xz" -C "$work/sparkle"

# The key file holds the 32-byte seed in base64. A real app keeps one key for good.
(umask 077 && printf '%s' "${SPARKLE_PRIVATE_KEY:-$(openssl rand -base64 32)}" > "$work/key")
public_key="$(node ../scripts/ed25519-public-key.mjs "$work/key")"
printf '%s\n' "$public_key" > dist/public-key.txt

sed "s|YOUR_SPARKLE_PUBLIC_KEY|$public_key|" Info.plist > "$work/Info.plist"
../scripts/build-mac-app.sh "$version" arm64 "$work/Info.plist" "$work/Hello.app"
zip="dist/Hello-$version-arm64.zip"
ditto -c -k --keepParent "$work/Hello.app" "$zip"
"$work/sparkle/bin/sign_update" --ed-key-file "$work/key" -p "$zip" > "$zip.sig"
ls -l dist
