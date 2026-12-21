#!/bin/sh
set -eu
cd "$(dirname "$0")"
. ./wasm-common.sh
export CARGO_TARGET_DIR="$PWD/target/python-web"
cargo build --locked --no-default-features --release --target wasm32-unknown-unknown
# Release archives append a Git revision to the producers section. Cargo installs omit it.
wasm-bindgen "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/turn_probe.wasm" \
  --target web --remove-producers-section --no-typescript --out-dir "$CARGO_TARGET_DIR" --out-name turn
artifact "$CARGO_TARGET_DIR/turn.js" ../playground/python/turn.js
artifact "$CARGO_TARGET_DIR/turn_bg.wasm" ../playground/python/turn_bg.wasm
