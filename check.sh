#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH="$PWD/.venv/bin:$PWD/node_modules/.bin:$PATH"
export PYO3_PYTHON="$PWD/.venv/bin/python"
cargo test --locked --manifest-path runtime/Cargo.toml
tsc -p test
node test/direct.mjs
python -B test/direct.py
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
