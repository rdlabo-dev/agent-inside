# Check a calculation after a lookup

Start with the lookup your app already has. A shipment can have a name, a
price and a mass described as `Shipment mass (g)`. Keep all three in the
public result. Ask for the mass in kilograms. If the agent already handles
that request and knows to hold back when asked about an unrecorded net
weight, keep the agent as it is.

If arithmetic errors remain, compare the **same model, tools and questions**
with a local calculator enabled on that agent. Add it to `plugins` when
creating the agent. The tool definition, model, storage and MCP server stay
the same. This code never adds an inference step. Check the cost of the
extra text as well as the answers.

The [TypeScript](../../docs/typescript/agent.md#add-a-calculated-fact-after-a-lookup)
and [Python](../../docs/python/agent.md#add-a-calculated-fact-after-a-lookup)
guides show how to use a calculator and test a local one without a package.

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
copy with the same SDK version can predate this option. Run Node examples in
the consumer project, outside this package. The source package's own
`install(ids)` entry point is retained for comparisons with the original
experiment. It is absent from the installed tarball.

The npm package includes its Wasm bytes. Decoding and instantiation wait
until the first field check. Python imports the native extension on first
use. Only install code you trust with the question, public numeric field
descriptions and selected values. These packages run in process.

## What reaches the model

1. After an authorized read the [runtime](../../runtime/src/read_facts.rs)
   checks that the public output schema is still offered unchanged. It uses
   fresh results only, including in a resumed conversation. It skips turns
   with actions, files, screen data or typed replies and incomplete reads.
2. A calculator checks the question, field name and description before it
   receives values. If two columns match, neither is used. The SDK supports
   records, arrays of records and a record with an array such as `items`.
   A calculator without a field matcher keeps the original restriction to
   one described numeric property on a single tool in a fresh conversation.
3. The matching calculators get only the selected column, in call and row
   order. They receive decimal strings. A missing, null or unsupported value
   prevents calculation on that whole column. Revoking access stops the turn.
4. Only one complete answer can contribute. Conflicts, exceptions, invalid
   results or excess size leave the ordinary request intact. A later read
   triggers a fresh check against all the original results in this turn.

The model gets the original public record and a separate line of JSON for
the calculation. For example, a conversion on the shipment lookup can add
the following line.

```json
{"calculation":{"plugin":"unit-conversion@1","field":"mass","description":"Shipment mass (g)","fact":"1.25kg"}}
```

A list gets one `facts` array aligned with the rows and, for a named list,
the `array` key. A calculator without a field matcher keeps the previous
single `fact` format without the description. Other tool results, stored
evidence, approvals and MCP responses stay unchanged.

## What the results mean

The [Node](tests/sdk.mjs) and [Python](tests/sdk.py) checks run the same
cases through the original test wrappers and the installed SDKs.
The wrappers are comparison fixtures for one scripted interaction. Do not
use them in applications. The tests compare expected notes, hidden fields,
revocation, original saved messages, tool calls and model requests. Skips
must match the entire disabled request. Every calculator runs on its own.
Combined builds also run all calculators in both registration orders.
The installed SDKs replay each case with a single field, with product names
and prices, and with an `items` list. These are three views of the same
problem. Optional `choices.json` cases test competing fields in a record
and in an `items` list. They assert which calculator receives values.

`dist/observations.json` records the case ID, enabled IDs, notes, read count,
model request count and saved read count. The disabled baseline is checked
separately. The installed comparisons, including the field descriptions and
list results, are in `dist/installed-observations.json`. File hashes depend
on the platform and toolchain. The printed legacy Node size includes the optimized
Wasm, glue, host and test adapter.
The native size is the extension alone. Compare the actual files in
`dist/packages/` for install sizes.

The scripted model always finishes with `done`. These results establish
what it receives and what stays in storage. Live accuracy, token use and
latency remain unmeasured.

See [how to add a calculator](plugins/README.md) for the source contract.
