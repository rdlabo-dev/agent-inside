# Agent Inside for Rust (experimental)

Use an existing Rust lookup with a synchronous read agent. See the
[Rust quickstart](../../docs/rust/README.md) for the inventory app, path
dependencies and setup. The [API reference](../../docs/rust/reference.md)
covers read tools and low-level turns.

## Check the SDK

Install rustfmt and Clippy for the target toolchain and run
`cargo install cargo-arc --version 0.6.2 --locked --debug` for cycle checks.
Run `sh sdk/rust/check.sh` from the repository root to check formatting,
the module graph (including tests and re-exports), tests, the inventory
example and Clippy. Run `cargo fmt --manifest-path sdk/rust/Cargo.toml` to format.

For the [shared replay](../../test/native/check.mjs), add the
`wasm32-unknown-unknown` target. Use the Node.js and wasm-bindgen versions
in the [CI setup](../../.github/actions/prepare-replay/action.yml). Run
`npm ci`, `sh eval/turn/build-host.sh` and then `sh sdk/rust/check.sh runtime`
to compare every request with Wasm using the same receipt stream. This covers
pending approval and reconciliation after a claimed write.
