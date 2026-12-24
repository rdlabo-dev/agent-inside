#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PATH="$PWD/.venv/bin:$PWD/node_modules/.bin:$PATH"
# Optimize only the Wasm shipped with the SDK. Keep native builds on the release defaults.
CARGO_PROFILE_RELEASE_OPT_LEVEL=z CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 \
  cargo build --locked --release --manifest-path runtime/Cargo.toml --target wasm32-unknown-unknown
out=sdk/typescript/core/dist
rm -rf "$out" sdk/typescript/mcp/dist sdk/typescript/auth/dist
wasm-bindgen --target web --out-name turn --out-dir "$out" runtime/target/wasm32-unknown-unknown/release/inside_turn.wasm
node scripts/package-turn.mjs "$out"
# Embed the same lease script shipped in the Python wheel for Node bundlers.
node -e 'const fs = require("node:fs"); console.log("export default " + JSON.stringify(fs.readFileSync(process.argv[1], "utf8")))' sdk/python/agent_inside/thread.lua > "$out/thread-script.js"
python sdk/python/agent_inside/_queries.py > "$out/thread-sql.js"
tsc -p sdk/typescript/core
tsc -p sdk/typescript/mcp
tsc -p sdk/typescript/auth
for package in core mcp auth; do cp LICENSE "sdk/typescript/$package/dist/"; done
if [ -d playground/python ]; then cp "$out/turn.js" playground/python/turn.js; fi
cp LICENSE sdk/python/LICENSE
(cd sdk/python && maturin build --release --locked -i "$OLDPWD/.venv/bin/python" -o ../../dist)
version=$(node -p "require('./package.json').version")
uv pip install --python .venv/bin/python --reinstall-package agent-inside dist/agent_inside-"$version"-*.whl
