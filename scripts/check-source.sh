#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PYO3_PYTHON="$PWD/.venv/bin/python"
npm run lint
npm run format:check
node --test test/release.test.mjs
.venv/bin/ruff check
.venv/bin/ruff format --check
.venv/bin/python sdk/python/check_imports.py
.venv/bin/python sdk/python/check_types.py
(
  cd runtime
  cargo fmt --check
  cargo clippy --locked --all-targets --all-features -- -D warnings
  cargo arc --include-tests --include-reexports check
)
cargo test --locked --manifest-path runtime/Cargo.toml
