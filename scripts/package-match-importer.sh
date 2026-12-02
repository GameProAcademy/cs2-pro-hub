#!/usr/bin/env bash
# Packages extensions/match-importer into public/downloads/cs2pro-match-importer-<version>.zip
# (served by the app at /downloads/… so every player can install it) and dist/ for releases.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
src="$here/extensions/match-importer"
version="$(node -e "console.log(require('$src/manifest.json').version)")"
name="cs2pro-match-importer-$version.zip"
mkdir -p "$here/public/downloads" "$here/dist"
tmp="$(mktemp -d)"
cp -r "$src" "$tmp/cs2pro-match-importer"
( cd "$tmp" && find cs2pro-match-importer -type f | sort | TZ=UTC zip -X -q -@ "$name" )
cp "$tmp/$name" "$here/public/downloads/$name"
cp "$tmp/$name" "$here/dist/$name"
rm -rf "$tmp"
# keep exactly one packaged version in public/downloads
find "$here/public/downloads" -name 'cs2pro-match-importer-*.zip' ! -name "$name" -delete
sha256sum "$here/public/downloads/$name"
