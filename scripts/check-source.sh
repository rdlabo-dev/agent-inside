#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PYO3_PYTHON="$PWD/.venv/bin/python"
npm run lint
npm run format:check
node --test test/release.test.mjs test/guides.test.mjs
.venv/bin/ruff check
.venv/bin/ruff format --check
.venv/bin/python sdk/python/check_imports.py
.venv/bin/python sdk/python/check_types.py
TEST_MYSQL_URL= TEST_POSTGRES_URL= TEST_REDIS_URL= PYTHONPATH=test:examples/storage .venv/bin/python examples/storage/test/approval_race.py
(
  cd runtime
  cargo fmt --check
  cargo clippy --locked --all-targets --all-features -- -D warnings
  cargo arc --include-tests --include-reexports check
)
cargo test --locked --manifest-path runtime/Cargo.toml
.venv/bin/python -B experiments/calculator-plugins/check.py
