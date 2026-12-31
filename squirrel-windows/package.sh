#!/usr/bin/env bash
# Builds the full package that Squirrel.Windows installs. Usage: ./package.sh 1.2.3
set -euo pipefail
cd "$(dirname "$0")"
version="${1:?usage: ./package.sh <version>}"

rm -rf dist
mkdir dist
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir "$work/_rels"
sed "s/{version}/$version/" HelloThoon.nuspec > "$work/HelloThoon.nuspec"
cp content-types.xml "$work/[Content_Types].xml"
cp rels.xml "$work/_rels/.rels"
# Squirrel takes the app from lib/net45, whatever it is written in
../scripts/build-payload.sh "$version" windows amd64 "$work/lib/net45/Hello.exe"
(cd "$work" && zip -qr "$OLDPWD/dist/HelloThoon-$version-full.nupkg" .)
ls -l dist
