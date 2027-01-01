# When does an agent need a plugin?

A customer asks for the weight of a parcel in grams. Your shipping tool
returns `1.875`. Is the model missing a unit, or did it get the conversion
wrong? **Try the tool alone first.**

In a [live test](../benchmark/partial-semantics/measurements.md#describe-the-reading-first),
one model answered `1.875` and another withheld the answer. Changing the
field description to `Parcel weight including packaging (kg)` was enough
for both to answer **1,875 g**. No plugin ran.

## Decide what to change

| What you see | What to try |
| --- | --- |
| The lookup returns the wrong record or value. | Fix the lookup and check access in the app. |
| The model lacks the unit, scope or tax basis. | Describe each field once in the public output schema. See [TypeScript](../docs/typescript/tools.md#describe-ambiguous-output-fields) or [Python](../docs/python/tools.md#describe-ambiguous-output-fields). |
| The unit varies by row, or the answer must always include it. | Return the unit with each value. A [request limit](../docs/reference/context.md#limits) can hide the schema. |
| The app already applies a rounding policy or determines whether stock can be sold. | Return the authorized decision from the tool. |
| The model sees the right record and units but still makes arithmetic mistakes. | Try an optional calculator. Test a question it should handle and one it must leave alone. |
| The model gets distracted by similar tools. | Test a plugin that narrows the list for one request. Check that it retains every tool needed for questions with multiple parts. |

Start with the [hook](../docs/reference/plugins.md#hook-signatures) that
matches the decision your app needs to make.

| Decision | TypeScript | Python |
| --- | --- | --- |
| What should the next model request include? Can the app already answer from fresh reads? | `beforeGenerate` | `before_generate` |
| How can the model fix invalid input? Can the app repair a read and submit it for validation again? | `onValidationError` | `on_validation_error` |
| Should the agent reject a proposed batch or draft and try again? | `afterGenerate` | `after_generate` |

The calculators use only the first hook. They add notes without making
a model call. A review that requests a retry consumes another step.
Compare final answers, missed lookups, retries and cost with and without
the plugin.

**Register only trusted code.** Plugins run inside your app. They can
read the question, available tool definitions and all public arguments
and results of eligible lookups this turn. The SDK supplies results on
demand to save work. Your app still controls what can be disclosed and
which actions need approval. See [the hook contract](../docs/reference/plugins.md).

## Write a plugin in your app

The [TypeScript](../docs/typescript/agent.md#adjust-the-next-model-request)
and [Python](../docs/python/agent.md#adjust-the-next-model-request) guides
use a lookup to answer “Can every guest on booking B42 sit in a pair?”
The plugin checks the booking ID and adds `all paired` for two guests.
Asking for the total leaves the request unchanged. Run the examples
without credentials.

Use the public `AgentPlugin` type with a stable ID. For this example,
one synchronous hook is enough. Call `getReads()` (Python `get_reads()`)
only for questions that need a result. For tool selection, use just the
question and tool definitions. Return nothing when unsure.
Keep the code in your app or distribute it as a package. You can do both without Rust or a change to
Agent Inside.

<details>
<summary>Use an existing tool ranker without reading results</summary>

Pass a local `rank` function that takes the question and tool definitions
and returns names in relevance order. Here an empty ranking means the
ranker is unsure. The plugin leaves the request unchanged in that case.
Returning an empty tool list would hide **every** tool.

The SDK runs the ranker once before checking the
[64 KiB request limit](../docs/reference/context.md#limits).
A shorter list can make an oversized catalog fit. If the request still
exceeds the limit after optional information is removed, the agent stops
with `request_size`.

```ts
import type { AgentPlugin, PluginTool } from '@agent-inside/core'

export function shortlist(
  rank: (question: string, tools: readonly PluginTool[]) => readonly string[],
): AgentPlugin {
  return {
    id: 'shortlist',
    hooks: {
      beforeGenerate({ question, tools }) {
        if (tools.length <= 10) return
        const names = rank(question, tools)
        if (names.length) return { activeTools: names.slice(0, 10) }
      },
    },
  }
}
```

```python
from agent_inside import AgentHooks, AgentPlugin


def shortlist(rank):
    def select(ctx):
        if len(ctx.tools) <= 10:
            return
        names = rank(ctx.question, ctx.tools)
        if names:
            return {"active_tools": names[:10]}

    return AgentPlugin(id="shortlist", hooks=AgentHooks(before_generate=select))
```

Register `shortlist(rank)` in `plugins`. Ranking determines membership.
The SDK retains the original order when presenting the selected tools.
No lookup result needs to be copied for this plugin.

</details>

## Try an official calculator

Open the relevant directory in [calculators](calculators/) to test one
package offline.

| A tool reports… | The user asks… | A calculator can add… |
| --- | --- | --- |
| Shipment mass of 1,250 g | What is the shipment mass in kilograms? | `1.25kg` from `unit-conversion` |
| Usable rope length of 120 cm | Is the usable length of the rope over 120 cm? | `usable(cm)>120: false` from `length-comparison` |

The prototypes supplied 3 of 32 requested conversions and 10 of 32
requested length checks in a [scripted test](../benchmark/partial-semantics/measurements.md#what-the-packages-actually-added).
They added nothing on 64 controls. This measures which notes reached the
model. Test the quality of its answers separately.

[Install](#install-a-local-package) just the calculators you need. The
following examples use both with an existing stock lookup. Omit either
entry and its import to try the other on its own.

```js
import { createAgent } from '@agent-inside/core'
import { unitConversion } from '@agent-inside/unit-conversion'
import { lengthComparison } from '@agent-inside/length-comparison'

export function stockAgent(model, findStock) {
  return createAgent({
    model,
    tools: { findStock },
    plugins: [unitConversion({ dimensions: ['mass'] }), lengthComparison()],
  })
}
```

```python
from agent_inside import Agent
from agent_inside_unit_conversion import unit_conversion
from agent_inside_length_comparison import length_comparison


def stock_agent(model, find_stock):
    return Agent(
        model,
        tools=[find_stock],
        plugins=[unit_conversion(dimensions=["mass"]), length_comparison()],
    )
```

Each calculator uses the same public hook as your own plugins. It looks
for one matching column and declines uncertain cases independently.
The filter above keeps only mass conversion notes. It does not restrict
read access. Notes that fit reach the model in registration order.
Test for conflicts when enabling both.

If another plugin supplies `replacements`, the model sees that view
followed by any notes that fit. Calculators and review hooks still see
the authorized original readings. Preserve row order and item identifiers
in the view so each fact stays associated with the correct item.

For a successful conversion, the calculator adds a line like this.

```json
{"calculation":{"description":"Shipment mass (g)","fact":"1.25kg","field":"mass","plugin":"unit-conversion"}}
```

This JSON is the calculator's choice of note text. For a list, `facts`
follows row order. A named list also has an `array` key. The original
result, saved lookup and MCP response remain unchanged.

## Install a local package

Use a checkout that contains the calculator you want in
`plugins/calculators/`. The SDK and packages here are experimental. A
registry release with the same version may predate this API. Follow the
[repository setup](../CONTRIBUTING.md#build-and-check) once. At the
repository root, run the assignment for the directory in your checkout.

| Calculator | Shell command |
| --- | --- |
| Convert measurements | `name=unit-conversion` |
| Compare lengths | `name=length-comparison` |

Build the chosen package in that shell.

```sh
repo="$PWD"
npm run build:plugin -- "$name"
```

For **TypeScript**, pack the SDK at the repository root. In the same
shell, switch to your npm project and install the local files. The tool
examples use Zod 4.

```sh
npm pack ./sdk/typescript/core --pack-destination dist
cd /path/to/your/npm-project
npm install "$repo"/dist/agent-inside-core-*.tgz "$repo"/plugins/dist/packages/"$name"/*.tgz zod@4
```

For **Python**, activate your app's virtual environment in that shell.
The SDK wheel comes from `npm run setup`.

```sh
uv pip install "$repo"/dist/agent_inside-*.whl "$repo"/plugins/dist/packages/"$name"/*.whl
```

Use the archives for one matching build. If you have several builds in
`dist/`, replace the wildcards with the filenames for your version.
Each calculator has its own npm tarball and wheel. Install only what
your agent uses.

## Build and check

To verify all calculators present in this checkout, run this from the
repository root after [setup](../CONTRIBUTING.md#build-and-check).

```sh
npm run build:plugin
```

Look for `Verified` and the number of questions and competing columns. In
a checkout without official calculators this still tests the
[test calculator](test/zero-probe/). That sample never ships.

The SDK build and the release workflow remain separate. Both package
versions and the required SDK versions follow the checkout, including
the Python spelling of release candidates. A package's ID stays the same
across upgrades. Keep the lockfile, exact application configuration and
input data when reproducing a result.

You can install and remove each calculator individually. Keep the SDK
and the calculators you use on the same version. Installing both adds
two copies of the shared arithmetic.

**Import cost and execution cost differ.** A static TypeScript import
can put the bindings and encoded Wasm in your app bundle even before a
calculation runs. Python imports the binding code with the package.
Each calculator waits until a generation after step 0 to instantiate its
Wasm or import its Python native extension. To measure the app without
a calculator, remove its import as well as its registration.

For size limits, package layout and tests, see
[how to contribute an official calculator](calculators/README.md#add-a-calculator).
