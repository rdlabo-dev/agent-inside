# Local calculators for read-only turns

This experiment checks what a model sees when a trusted local function can
derive a fact from the user's question and the public result of a read. The
TypeScript and Python SDKs run unchanged. The package is private. Neither SDK
installs these calculators or accepts a new option.

## Run the experiment

Use the [repository setup](../../CONTRIBUTING.md#build-and-check) with Node 24,
CPython 3.12, Rust 1.100.1 and wasm-bindgen 0.2.105 on Linux or macOS.
From the repository root, after `npm run setup`, run

```sh
.venv/bin/python -B experiments/calculator-plugins/check.py
```

The check also runs in `npm run test:source`. It uses the checkout's built
SDKs, pinned Binaryen and a scripted model. Once dependencies are cached,
the check works offline with `CARGO_NET_OFFLINE=true`. No model key is needed.

The first build contains the current [plugin directories](plugins/). An
empty list of directories is valid. The second build adds a [test-only
calculator](tests/zero-probe@1/mod.rs) in a temporary copy and runs the same
checks. On a host-only checkout, look for four matching active rows in the
second build. Two questions get notes. Two are skipped. The example reads
`0` and `7` in order and checks both `true` and `false`. The temporary copy
is removed on exit.

Each plugin supplies its own examples and expected results. Run examples
from this directory with `node --input-type=module` or the repository's
`../../.venv/bin/python`. The Node import resolves the package inside its
own source tree. The Python import loads the local native binding. Both
`install([])` calls bypass loading the engine.

## What reaches the model

- Start with one new, read-only turn. The SDK controls access, runs the
  existing tool and validates the output. The [Node](tests/turn.mjs) and
  [Python](tests/turn.py) test adapters pair each visible result with the
  call, arguments and output definition offered in this turn.
- All reads must come from the same tool with the same single numeric
  property and description. The matching result must have only that key.
  No property map, formula or per-tool configuration is needed from the app.
- A calculator gets the current question, key, description and ordered
  decimal values. An accepted calculation returns one `{plugin, field, fact}`
  per read. Any ambiguity between calculators, missing result or empty fact
  leaves the request unchanged.
- Only the generation copy changes. Each result becomes two JSON lines in
  a text value, the original public result followed by a separate
  `calculation` object. If the serialized request with notes exceeds 65,536
  UTF-8 bytes, all notes are dropped. This local limit counts the adapter's
  representation, which differs between SDKs.

The adapters assume one fresh scripted interaction with known read-only
tools. They depend on the current custom model request shape, including the
TypeScript SDK's output description and read IDs. They are test fixtures.
They do not handle resumed turns, screen data, attachments, writes, approvals,
streaming or MCP. Do not share one adapter across turns. The experiment
provides no isolation for third-party code.

## What the results mean

[Node](tests/sdk.mjs) and [Python](tests/sdk.py) each check the expected
notes, original saved values, hidden fields, revocation, tool calls and
scripted requests. A skipped calculation must preserve the entire model
request. All saved messages must match the disabled run structurally, even
when a question contains the word `calculation`. Each case runs disabled,
individually enabled, and with all
calculators in both orders when there is more than one. The runner compares
both SDKs and records active rows in `dist/observations.json`. Each row
contains the case ID, enabled IDs, notes, read count, model request count
and saved read count. The baseline is asserted separately.

The check prints file sizes, build hashes and the hash of the observations.
Node size includes the optimized Wasm, generated glue, host and test adapter.
The Python number is the native extension alone. The SDK and fixtures are
excluded. Binary hashes are comparable on the same platform and toolchain.
The model always ends with `done`. These results measure the supplied facts
and side effects. Live accuracy, token use and latency remain unmeasured.

See [how to add a calculator](plugins/README.md) for the input contract and
the independent positive and negative cases required for an extension.
