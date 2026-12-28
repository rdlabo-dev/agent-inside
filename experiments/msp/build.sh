#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p dist
cargo build --offline --locked --release --no-default-features --features equation --lib --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/msp.wasm dist/equation.wasm
cargo build --offline --locked --release --no-default-features --lib --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/msp.wasm dist/fields.wasm
cargo build --offline --locked --release --lib --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/msp.wasm dist/msp.wasm
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
for(const file of ['dist/fields.wasm','dist/msp.wasm','dist/equation.wasm']){
const bytes=readFileSync(file);
console.log(file, bytes.length, 'bytes');
assert.ok(bytes.length<=100000,'exceeds 100,000 bytes');
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
}
JS

meter/node_modules/.bin/esbuild golf/property.mjs --minify --target=es2024 --format=esm --charset=utf8 --outfile=dist/property.mjs
meter/node_modules/.bin/esbuild golf/kit.mjs --bundle --minify --target=es2024 --format=esm --charset=utf8 --outfile=dist/kit.mjs
