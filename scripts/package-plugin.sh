#!/usr/bin/env bash
# Run the plugin tests, then zip plugin/ as dist/tabby-coding-agent-remote-status-<version>.zip.
# Unzip it into %APPDATA%\tabby\plugins\node_modules\ on Windows.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
cd "$repo"

node plugin/test.js
version=$(node -p 'require("./plugin/package.json").version')
out="dist/tabby-coding-agent-remote-status-$version.zip"
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT

mkdir -p dist "$staging/tabby-coding-agent-remote-status"
cp plugin/package.json plugin/index.js plugin/tracker.js plugin/custom.css "$staging/tabby-coding-agent-remote-status/"
rm -f "$out"
(cd "$staging" && python3 -I -m zipfile -c "$repo/$out" tabby-coding-agent-remote-status)
echo "wrote $out"
