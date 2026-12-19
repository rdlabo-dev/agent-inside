# Rust examples and checks

Run the [stock quickstart](README.md) for a complete application with two
shops. To adapt [the example](../../sdk/rust/examples/inventory.rs), replace
the in-memory lookup with your service and the scripted callback with
[your provider](providers/README.md). Keep the shop identifier out of
model inputs.

## Check the binding

From the repository root, run the [workflow tests](../../sdk/rust/tests/workflow.rs).

```sh
cargo test --locked --manifest-path sdk/rust/Cargo.toml --test workflow
```

The [read scenarios](../../test/fixtures/tool-contract/agent-reads.v1.json)
check proposed calls, evidence and revocation. The
[correction cases](../../test/fixtures/tool-contract/argument-correction.v1.json)
start with the wrong SKU and verify that only the requested SKU reaches
the lookup. The tests also compare direct values with JSON receipts
through review, execution and completion.

For the cross-language [replay](../../test/native/check.mjs), follow the
[SDK checks](../../sdk/rust/README.md). Replay compares each runtime request
against Wasm. These offline checks do not measure live model quality.

See [TypeScript examples](../typescript/examples.md).
