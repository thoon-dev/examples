#!/usr/bin/env bash
# Compiles the Go program in cli-app as the payload of a desktop example.
# Usage: scripts/build-payload.sh <version> <goos> <goarch> <output>
set -euo pipefail
version="$1" goos="$2" goarch="$3" output="$4"
mkdir -p "$(dirname "$output")"
output="$(cd "$(dirname "$output")" && pwd)/$(basename "$output")"
cd "$(dirname "$0")/../cli-app"
CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" go build -trimpath -ldflags "-s -w -X main.version=$version" -o "$output" .
