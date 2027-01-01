#!/usr/bin/env bash
# Builds an archive per platform and SHA256SUMS into dist/. Usage: ./build.sh 1.2.3
set -euo pipefail
cd "$(dirname "$0")"
version="${1:?usage: ./build.sh <version>}"

rm -rf dist
mkdir dist
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

build() { # goos goarch binary
  CGO_ENABLED=0 GOOS="$1" GOARCH="$2" go build -trimpath -ldflags "-s -w -X main.version=$version" -o "$work/$1-$2/$3" .
}

build darwin arm64 hello-thoon
tar -czf "dist/hello-thoon-$version-darwin-arm64.tar.gz" -C "$work/darwin-arm64" hello-thoon

build linux amd64 hello-thoon
tar -czf "dist/hello-thoon-$version-linux-x64.tar.gz" -C "$work/linux-amd64" hello-thoon

build windows amd64 hello-thoon.exe
(cd "$work/windows-amd64" && zip -q "$OLDPWD/dist/hello-thoon-$version-windows-x64.zip" hello-thoon.exe)

cd dist
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum -- hello-thoon-* > SHA256SUMS
else
  shasum -a 256 -- hello-thoon-* > SHA256SUMS
fi
cat SHA256SUMS
