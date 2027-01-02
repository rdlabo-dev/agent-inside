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

[Install the local build](#install-a-local-package). TypeScript apps
import named factories from **`@agent-inside/plugins`**. Register only
the ones that should run for this agent. Python apps install the
corresponding wheels separately.

| A tool reports… | The user asks… | Factory and extra fact |
| --- | --- | --- |
| Shipment mass of 1,250 g | What is the shipment mass in kilograms? | [`unitConversion()`](calculators/unit-conversion/) adds `1.25kg` |
| Usable rope length of 120 cm | Is the usable length over 120 cm? | [`measurementComparison()`](calculators/measurement-comparison/) adds `usable(cm)>120: false` |

The prototypes supplied 3 of 32 requested conversions and 10 of 32
requested length checks in a [scripted test](../benchmark/partial-semantics/measurements.md#what-the-packages-actually-added).
They added nothing on 64 controls. This measures which notes reached the
model. Test the quality of its answers separately.

Use your existing model and stock tools.

```ts
import { createAgent } from '@agent-inside/core';
import { unitConversion, measurementComparison } from '@agent-inside/plugins';

createAgent({
  model,
  tools,
  plugins: [
    unitConversion(),
    measurementComparison(),
  ],
});
```

```python
from agent_inside import Agent
from agent_inside_unit_conversion import unit_conversion
from agent_inside_measurement_comparison import measurement_comparison

Agent(model, tools=tools, plugins=[unit_conversion(), measurement_comparison()])
```

Each calculator uses the same public hook as your own plugins. It looks
for one matching column and declines uncertain cases independently.
Use either calculator alone or both together. By default each supports
length, mass, volume, duration and energy. To limit calculations to the
dimensions your app needs, pass a nonempty list to either factory.

```ts
unitConversion({ dimensions: ['mass'] })
measurementComparison({ dimensions: ['mass', 'volume'] })
```

```python
unit_conversion(dimensions=["mass"])
measurement_comparison(dimensions=["mass", "volume"])
```

The filter controls which calculations are added. Read access stays the
same. When included, notes appear in registration order. See the
[offline comparison results](../benchmark/partial-semantics/comparison/)
for examples of matching and missed questions in each dimension.

If another plugin supplies `replacements`, keep every row in its original
position with its identifier so each calculation matches the right item.
Calculators and review hooks still see the authorized original readings.

The [64 KiB limit](../docs/reference/context.md#limits) applies to the
full model request. If the replacement fits only without the notes, the
SDK can send it without them. If the SDK falls back to the original
results, it does not retry the replacement's notes with those results.

For a successful conversion, the calculator adds a line like this.

```json
{"calculation":{"description":"Shipment mass (g)","fact":"1.25kg","field":"mass","plugin":"unit-conversion"}}
```

This JSON is the calculator's choice of note text. For a list, `facts`
follows row order. A named list also has an `array` key. The original
result, saved lookup and MCP response remain unchanged.

## Install a local package

These plugins are experimental. Use the SDK and plugins from the same
checkout. A registry release with the same version may predate this API.
After [setup](../CONTRIBUTING.md#build-and-check), build from the repository root.

```sh
repo="$PWD"
npm run build:plugin
```

For **TypeScript**, pack the SDK, then install it and the single plugins
archive in your app. The tool examples use Zod 4.

```sh
npm pack ./sdk/typescript/core --pack-destination dist
cd /path/to/your/npm-project
npm install "$repo"/dist/agent-inside-core-*.tgz "$repo"/plugins/dist/packages/plugins/*.tgz zod@4
```

For **Python**, activate your app's virtual environment and install the
SDK and the wheel for each calculator you need.

```sh
uv pip install "$repo"/dist/agent_inside-*.whl "$repo"/plugins/dist/packages/unit-conversion/*.whl "$repo"/plugins/dist/packages/measurement-comparison/*.whl
```

If you have several builds in `dist/`, use the exact filenames for your version.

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

The npm archive includes all official calculators. Each has a separate
Wasm module. Bundlers such as esbuild can remove unused modules when
you import individual factories. Using multiple calculators includes
their separate copies of the arithmetic code. A targeted check such as
`npm run build:plugin -- unit-conversion` tests a subset and updates
its Python wheel only. Run the full build to refresh the npm archive.

**Import cost and execution cost differ.** A static TypeScript import
can put the bindings and encoded Wasm in your app bundle even before a
calculation runs. Python imports the binding code with the package.
Each calculator waits until a generation after step 0 to instantiate its
Wasm or import its Python native extension. To measure the app without
a calculator, remove its import as well as its registration.

For size limits, package layout and tests, see
[how to contribute an official calculator](calculators/README.md#add-a-calculator).
