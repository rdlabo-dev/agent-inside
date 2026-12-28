#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node golf/build.mjs
sh golf/compile.sh one
sh golf/compile.sh inline
meter/node_modules/.bin/esbuild golf/window.mjs --minify --target=es2024 --format=esm --charset=utf8 --outfile=dist/window.mjs
python3 golf/tables.py --tiny
sh golf/compile.sh tiny
for variant in micro small; do
  if test "$variant" = small; then python3 golf/tables.py; fi
  sh golf/compile.sh chunks
  for ext in wasm raw.wasm; do cp "dist/chunks.$ext" "dist/$variant.$ext"; done
done
node golf/check.mjs >dist/golf-dev.json
