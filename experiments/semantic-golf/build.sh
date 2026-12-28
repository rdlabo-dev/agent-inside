#!/bin/bash
set -eu
cargo test
cargo build --release
for target in x86_64-unknown-linux-gnu wasm32-unknown-unknown; do
  cargo build --release --lib --target "$target"
  ext=wasm
  if [[ $target == x86* ]]; then ext=so; fi
  for kind in empty golf full; do
    rustc --edition 2021 --target "$target" --crate-type cdylib -C panic=abort -C opt-level=z -C lto -C codegen-units=1 -C strip=symbols --extern semantic_golf=target/$target/release/libsemantic_golf.rlib --cfg "$kind" -o target/$kind.$ext probe.rs
  done
done
node check.mjs
for file in target/{empty,golf,full}.{wasm,so} src/golf.rs; do
  echo "$file $(wc -c < "$file") $(gzip -9nc "$file" | wc -c)"
done
cat src/{lib,types,golf,binding,confidence}.rs > target/source
echo "full source $(wc -c < target/source) $(gzip -9nc target/source|wc -c)"
for file in src/golf.rs target/source; do
  echo "$file + ABI $(cat "$file" probe.rs|wc -c) $(cat "$file" probe.rs|gzip -9nc|wc -c)"
done
test "$(wc -c < target/full.wasm)" -le 100000
