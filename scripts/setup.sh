#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm ci --ignore-scripts --no-audit --no-fund
uv venv --allow-existing --python 3.12 .venv
uv pip install --python .venv/bin/python maturin==1.16.0 mcp==2.4.0 httpx2==2.18.1 ruff==0.17.8 grimp==3.21 griffe==1.15.0
npm run build
