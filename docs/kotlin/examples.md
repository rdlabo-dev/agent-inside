# Try the Kotlin/JVM examples

Start with the [inventory app](../../examples/kotlin/Inventory.kt) using the [quickstart](README.md).
Change the starting north count from 12 to 15 and update the two expected answers to 15 and 14.
Leave the south count at 99. Run `sh sdk/kotlin/check.sh --example` again and expect `15 bottles -> 14 bottles`.

## Test corrections

Run `sh sdk/kotlin/check.sh` from the repository root. The [scenario tests](../../sdk/kotlin/tests/Scenarios.kt) use the
[shared scripts](../../test/fixtures/tool-contract/agent-reads.v1.json).
In `clarify` the model guesses red and must ask which SKU the user meant without reading anything.
In `multiple` the model must receive red and white counts in order.
The [argument cases](../../test/fixtures/tool-contract/argument-correction.v1.json) require one read of the corrected SKU.

## Compare native turns with WebAssembly

This optional check also needs Node.js 22.23.3, the Rust target `wasm32-unknown-unknown` and `wasm-bindgen-cli` 0.2.105.
See the [CI setup](../../.github/actions/prepare-replay/action.yml).

```sh
npm ci
sh eval/turn/build-host.sh
sh sdk/kotlin/check.sh --replay
```

Pass a prepared checkout’s absolute `runtime` directory after `--replay` to reuse its reference build at the same revision.
The [comparison](../../test/native/check.mjs) requires matching JSON requests for the same receipts.
It checks protocol behavior, including recovery and Unicode. It makes no live model calls.

[TypeScript examples](../typescript/examples.md)
