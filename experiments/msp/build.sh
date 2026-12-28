#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p dist
cargo build --offline --locked --release --lib --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/msp.wasm dist/msp.wasm
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const bytes=readFileSync('dist/msp.wasm');
console.log('Raw Wasm', bytes.length, 'bytes');
assert.ok(bytes.length<=100000,'exceeds 100,000 bytes');
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
JS
