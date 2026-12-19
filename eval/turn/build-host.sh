#!/bin/sh
set -eu
cd "$(dirname "$0")/../../runtime"
cargo build --locked --release --target wasm32-unknown-unknown
cd ../eval/turn
wasm-bindgen ../../runtime/target/wasm32-unknown-unknown/release/turn_probe.wasm --target web --out-dir dist
echo '{"type":"module","private":true}' > dist/package.json
../../node_modules/.bin/esbuild host.ts --bundle --format=esm --outfile=dist/host.js
