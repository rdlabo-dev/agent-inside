#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PYO3_PYTHON="$PWD/.venv/bin/python"
cargo test --locked --manifest-path runtime/Cargo.toml
# Exercise only what a consumer can install. Keep the checkout out of module resolution.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unset NODE_PATH PYTHONPATH
npm pack ./sdk/typescript/core ./sdk/typescript/mcp --pack-destination "$tmp" --silent
cp -R test tsconfig.json dist/agent_inside-*.whl "$tmp/"
node -p 'JSON.stringify({private:true,type:"module",devDependencies:require("./package.json").devDependencies})' > "$tmp/package.json"
cd "$tmp"
uv venv --python 3.12 .venv
export PATH="$PWD/.venv/bin:$PWD/node_modules/.bin:$PATH"
npm install --ignore-scripts --no-audit --no-fund --omit=dev ./agent-inside-core-*.tgz
uv pip install ./*.whl
test ! -d node_modules/@modelcontextprotocol
python -c 'from importlib.util import find_spec; assert find_spec("mcp") is None'
node test/direct.mjs
python -B test/direct.py

npm install --ignore-scripts --no-audit --no-fund ./agent-inside-mcp-*.tgz
uv pip install "./$(basename ./*.whl)[mcp]" httpx2==2.18.1
tsc -p test --skipLibCheck false
node test/agent.mjs
python -B test/agent.py
node test/mcp-read.mjs
python -B test/mcp_read.py
node test/thread.mjs
node test/approval.mjs
python -B test/app_http.py
node test/compare.mjs
python -B test/thread.py
python -B test/journey.py
