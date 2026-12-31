# Local calculators for read-only turns

Register a trusted calculator in `plugins` on one agent. Keep the model and
tools you already use. The SDK calls `provideReadFacts` in TypeScript or
`provide_read_facts` in Python between a successful lookup and the next
model answer. The [TypeScript](../../docs/typescript/agent.md#add-a-calculated-fact-after-a-lookup)
and [Python](../../docs/python/agent.md#add-a-calculated-fact-after-a-lookup)
guides show how to write and try a plugin with no extra package.

The optional calculator packages here are **local builds**. No release
includes them yet. The core SDK imports neither package. The directory
[plugins/](plugins/) determines which factories a build exports.

## Run the experiment

Follow the [repository setup](../../CONTRIBUTING.md#build-and-check) with Node 24,
CPython 3.12, Rust 1.100.1 and wasm-bindgen 0.2.105 on Linux or macOS.
After `npm run setup`, run this from the repository root.

```sh
.venv/bin/python -B experiments/calculator-plugins/check.py
```

The check also runs in `npm run test:source`. It uses the checkout's built
SDKs, pinned Binaryen and a scripted model. Once dependencies are cached,
the check works offline with `CARGO_NET_OFFLINE=true`. No model key is needed.

1. Build the reviewed calculator directories. If any exist, the check
   writes an npm tarball and a Python wheel to `dist/packages/` under this
   directory. It installs them in a temporary consumer and replays the
   [Node](tests/installed.mjs) and [Python](tests/installed.py) journeys.
   Look for `Installed archives match the scripted panel`.
2. Add a [test-only calculator](tests/zero-probe@1/) to a temporary copy and
   repeat. On the host branch alone, the first build has no calculators or
   archives. A successful build replaces the previous set of archives, even
   when it is empty. The second build has four matching active rows. Two get notes and
   two are skipped. Its files are removed on exit.

For a local app, use the SDK **from this checkout** with the matching
`@agent-inside/plugins` tarball or `agent-inside-plugins` wheel. A registry
copy with the same SDK version can predate the hook. Run Node examples in
the consumer project, outside this package. The source package's own
`install(ids)` entry point is retained for comparisons with the original
experiment. It is absent from the installed tarball.

The npm package includes its Wasm bytes. Decoding and instantiation wait
for the first eligible reading. The Python package imports the native
extension on first use. Both packages include only the factories built
from the reviewed source tree. Installing a factory on an agent is a trust
decision. In-process plugins have access to the full question and every
eligible reading. They have no sandbox.

## What reaches the model

- Start a fresh read-only conversation. The SDK checks access, runs the
  app's existing tool and validates the public output. It skips the hook
  for previous conversations, actions, screen data, files and typed replies.
- The [runtime](../../runtime/src/read_facts.rs) requires the same tool and
  unchanged output schema with a single described numeric field. All
  original readings so far in this turn must qualify. A batch cut short by
  the step limit or an exhausted model budget cannot trigger a calculator.
  The host supplies
  only the question, field name, description and ordered decimal strings.
- A plugin returns one nonblank string per reading or declines the whole
  batch. Only one plugin may answer. Conflicts, errors, malformed results
  and oversized notes preserve the ordinary request. Revoking access stops
  disclosure. An optional calculation never grants permission.
- For accepted notes, each tool result in the generation request becomes
  text with two JSON lines, the original public result followed by a
  `calculation` object containing `plugin`, `field` and `fact`. The tool,
  saved readings, approvals and MCP responses remain unchanged. A later
  read causes all notes to be recomputed from the original values. It
  cannot retract an earlier model request.

## What the results mean

The [Node](tests/sdk.mjs) and [Python](tests/sdk.py) checks run the same
cases through the original test wrappers and the installed SDK hook.
The wrappers are comparison fixtures for one scripted interaction. Do not
use them in applications. The tests compare expected notes, hidden fields,
revocation, original saved messages, tool calls and model requests. Skips
must match the entire disabled request. Every calculator runs on its own.
Combined builds also run all calculators in both registration orders.

`dist/observations.json` records the case ID, enabled IDs, notes, read count,
model request count and saved read count. The disabled baseline is checked
separately. File hashes depend on the platform and toolchain. The printed
legacy Node size includes the optimized Wasm, glue, host and test adapter.
The native size is the extension alone. Compare the actual files in
`dist/packages/` for install sizes.

The scripted model always finishes with `done`. These results establish
what it receives and what stays in storage. Live accuracy, token use and
latency remain unmeasured.

See [how to add a calculator](plugins/README.md) for the source contract.
