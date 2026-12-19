#!/bin/sh
set -eu
cd "$(dirname "$0")"
. ./wasm-common.sh
mkdir -p target/npm
rustfmt --edition 2024 --check npm.rs
rustc --edition=2024 --test npm.rs -o target/npm-tests
target/npm-tests
export CARGO_TARGET_DIR="$PWD/target/npm"
RUSTFLAGS="$RUSTFLAGS -C link-arg=-zstack-size=65536 -C opt-level=z -C panic=abort -C strip=symbols" \
  cargo rustc --crate-type=cdylib --locked --release --target wasm32-unknown-unknown --example npm
rustc --edition=2024 --cfg bindings npm.rs -o target/bindings
target/bindings > target/npm/abi.ts
artifact target/npm/abi.ts ../sdk/typescript/core/src/loop/abi.ts
artifact target/npm/wasm32-unknown-unknown/release/examples/npm.wasm ../sdk/typescript/core/turn.wasm
