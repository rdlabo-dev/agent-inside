#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
name=$1
shift
rustc --edition=2024 --crate-type=cdylib --target wasm32-unknown-unknown \
  -C opt-level=z -C panic=abort -C lto=fat -C codegen-units=1 -C strip=symbols -C link-arg=-zstack-size=8192 \
  -o "dist/$name.raw.wasm" "golf/$name.rs" "$@"
dist/tools/node_modules/.bin/wasm-opt --enable-bulk-memory --enable-sign-ext --enable-mutable-globals \
  --enable-nontrapping-float-to-int -Oz "dist/$name.raw.wasm" -o "dist/$name.wasm"
wc -c "dist/$name.raw.wasm" "dist/$name.wasm"
