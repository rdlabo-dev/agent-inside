# Add a calculation to an existing lookup

Start with the app's lookup. Give each public quantity a clear name, scope
and unit. If the app already computes an answer, return it in the tool.
Keep the same model and tools when testing a calculator. Check a question
it should answer and one it must leave alone.

An agent can use a local object, another developer's package or one of
the [official calculators](calculators/). Installing a package has no effect
on any agent. Pass the returned object in that agent's `plugins` list to
enable it. Omit it to disable it. No model wrapper, tool rewrite, global
registration or new inference step is required.

For example, a shipment search already returns a name, a price and a
measurement described as `Shipment mass (g)`. If the conversion package is
present in your checkout, the following functions take your existing model
and lookup. Run these examples with the locally installed packages.

```js
import { createAgent } from '@agent-inside/core'
import { unitConversion } from '@agent-inside/unit-conversion'

export function shipmentAgent(model, findShipments) {
  return createAgent({
    model,
    tools: { findShipments },
    plugins: [unitConversion({ dimensions: ['mass'] })],
  })
}
```

```python
from agent_inside import Agent
from agent_inside_unit_conversion import unit_conversion


def shipment_agent(model, find_shipments):
    return Agent(model, tools=[find_shipments], plugins=[unit_conversion(dimensions=["mass"])])
```

With a single mass reading of 1,250 g, “What is the shipment mass in
kilograms?” can add `1.25kg` to the next model input. Asking for the *net*
shipment mass must leave that input alone because the lookup does not
specify whether the mass is net. The model still decides what to say.

## Write a calculator for your app

The [TypeScript](../docs/typescript/agent.md#add-a-calculated-fact-after-a-lookup)
and [Python](../docs/python/agent.md#add-a-calculated-fact-after-a-lookup)
guides show a complete guest-pairing example that uses only the public SDK.
A normal object in your app or a separate package is enough. No Rust build
or entry in this repository is required for that workflow.

- Give the object a unique stable ID such as `guest-pairs`. The SDK rejects
  duplicates when creating the agent. Your package manager handles versions.
- Match the question, field name and public description before seeing values.
  A match across two columns is ambiguous. No calculator gets either column.
- For the selected column, return a fact for every reading, in order, or
  decline the entire batch. A failed callback contributes nothing. If two
  calculators produce complete answers, neither wins by registration order.
- Use trusted code. The SDK checks access before each callback and inference.
  The callbacks run in your process and can see the question and public field
  metadata. Access revocation stops the turn. A callback cannot approve a write.

The [shared runtime](../runtime/src/read_facts.rs) uses fresh reads, including
new reads on a resumed conversation. It accepts records, lists of records
and a named list inside a record. Missing values, ambiguous schemas, incomplete
reads, actions, files, screen context, typed replies or an oversized request
prevent a calculation. A later lookup starts from the original readings.
A single complete answer adds a JSON line only to the model's copy.

```json
{"calculation":{"plugin":"unit-conversion","field":"mass","description":"Shipment mass (g)","fact":"1.25kg"}}
```

For a list, `facts` follows the row order. A named list also has an `array`
key. Saved records, approvals, other tool outputs and MCP responses stay intact.

## Build and check

These are local builds. Use matching SDKs from this checkout. A published
SDK with the same version number may predate this interface. Follow the
[repository setup](../CONTRIBUTING.md#build-and-check) once, then run the
following from the repository root.

```sh
npm run build:plugin
```

That command verifies the [test calculator](test/zero-probe/) even in a
checkout without any official calculators. Look for `Verified` and the
number of questions and competing columns. The sample is never part of a
distributed package.

To build only one installed source directory, pass its name. For example,
when `plugins/calculators/unit-conversion/` exists, run the following.

```sh
npm run build:plugin -- unit-conversion
```

Each calculator produces its own npm tarball and Python wheel in
`plugins/dist/packages/<name>/`. Install only the packages your app uses.
The SDK build and the release workflow remain separate. Both package
versions and the required SDK versions follow the checkout, including
the Python spelling of release candidates. A package's ID stays the same
across upgrades. Keep the lockfile, exact application configuration and
input data when reproducing a result.

A TypeScript package contains only its calculator's Wasm and bindings.
It instantiates Wasm on the first field check. A wheel loads its own
native extension on first use. You can install and remove each calculator
individually. Upgrade the SDK and the official calculators you use together
to the same version. Installing both calculators includes two copies of
the shared arithmetic.

The package check allows 38,000 bytes of optimized Wasm per official
calculator, leaving 24,000 bytes for SDK support in a 100,000-byte budget
for two calculators. This counts raw Wasm before npm compression. It
also checks the initial two pages of linear memory and storage reuse on
repeat calls. These checks apply to the packages built here. They impose
no limit on a calculator object defined in your app.

## Add a calculator

For an official calculator, start from [zero-probe](test/zero-probe/).
Create one directory under `calculators/`. Its name is the ID both factories
return. The [package check](scripts/check.py) derives the export names from
that directory and calls each factory without arguments. Supply defaults
for any options. These naming conventions apply to official packages only.
An app can pass a local calculator object directly.

| File | What belongs here |
| --- | --- |
| `runtime/mod.rs` | Select a field and calculate the complete batch in Rust. Keep declarations in `runtime/types.rs` when needed. |
| `sdk/typescript/index.ts` | Export a camelCase factory. For `mass-converter`, `massConverter()` must work without arguments. Put aliases and interfaces in `types.ts`. The compiler emits the declarations. |
| `sdk/python/__init__.py` | Export a snake_case factory. For `mass-converter`, `mass_converter()` must work without arguments. Put data and type declarations in `_types.py`. |
| `test/cases.json` | Shared positive and negative examples. Each row has a case ID, question, field, public description, serialized number tokens and expected answer. Use `null` for a skip or an array of the ID followed by one fact per token. |
| `test/choices.json` | Optional competing columns. Give a question, field-to-description-and-value pairs, and the expected field and fact or `null` for no disclosure. |
| `test/typescript.mts` and `test/python.py` | Exercise the same examples and factory options against the installed packages. |
| `README.md` | Show the lookup, settings, expected result and a case where the calculator declines. |

Keep recognition and arithmetic in the [Rust module](runtime/src/lib.rs).
Use the shared [decimal](../runtime/src/decimal.rs) and [unit](runtime/src/unit.rs)
helpers where appropriate. The Wasm target uses `no_std` with `alloc`.
Use `alloc` for strings and collections and `core` for library functions.
Keep the parser iterative so that the stack stays bounded. Use the SDK
bindings for language-specific
validation and copy options at construction. A filter must apply during
field selection and calculation.

The [check](scripts/check.py) compares raw and optimized Wasm, exercises
the installed public APIs and checks the same results in both SDKs. It
covers single-field, record and list shapes, both registration orders,
revoked access and removal of an independently installed calculator.
`plugins/dist/installed-observations.json` records the official calculators
checked by the last successful run. It contains `{}` after a probe-only run. The fixed model always returns `done`. The checks establish which
facts reach the model, not live answer quality, token use or latency.
