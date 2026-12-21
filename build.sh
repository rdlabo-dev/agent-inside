#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH="$PWD/.venv/bin:$PWD/node_modules/.bin:$PATH"
cargo build --locked --release --manifest-path runtime/Cargo.toml --target wasm32-unknown-unknown
out=sdk/typescript/core/dist
rm -rf "$out" sdk/typescript/mcp/dist sdk/typescript/auth/dist
wasm-bindgen --target web --out-name turn --out-dir "$out" runtime/target/wasm32-unknown-unknown/release/inside_turn.wasm
# Include the freshly compiled module in the lazy import. No filesystem or HTTP loader at runtime.
node --input-type=module <<'JS'
import {readFileSync,appendFileSync,unlinkSync} from 'node:fs'
const root='sdk/typescript/core/dist/turn'
const bytes=readFileSync(root+'_bg.wasm','base64')
appendFileSync(root+'.js', `\ninitSync({module:Uint8Array.from(atob('${bytes}'),c=>c.charCodeAt(0))});\n`)
unlinkSync(root+'_bg.wasm')
unlinkSync(root+'_bg.wasm.d.ts')
JS
tsc -p sdk/typescript/core
tsc -p sdk/typescript/mcp
tsc -p sdk/typescript/auth
for package in core mcp auth; do cp LICENSE "sdk/typescript/$package/dist/"; done
if [ -d playground/python ]; then cp "$out/turn.js" playground/python/turn.js; fi
cp LICENSE sdk/python/LICENSE
(cd sdk/python && maturin build --release --locked -i "$OLDPWD/.venv/bin/python" -o ../../dist)
uv pip install --python .venv/bin/python --reinstall-package agent-inside dist/agent_inside-*.whl
