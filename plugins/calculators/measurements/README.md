# Convert measurements and check limits

A parcel weighs 1,250 g. “How many kilograms?” and “Is it under 2 kg?”
both depend on the same measurement. The experimental `measurements()`
plugin adds an exact conversion or a comparison to the next model request.
It runs locally and leaves the final answer to the model.

**Start with the tool.** Describe the quantity and unit once, for example
`Shipment mass (g)`. If packaging matters, state whether it is included.
In an [earlier trial](../../../benchmark/partial-semantics/measurements.md#describe-the-reading-first),
adding a description alone fixed the answer. If the described tool works
on your questions, skip the plugin. If the carrier applies its own rounding
or eligibility rules, return its decision from the service.

Try the plugin when the model understands the field but moves a decimal
point or treats “over” as “at least”. A full minute meets a one-minute
minimum but does not exceed it. The calculator compares units without
rounding even when the requested conversion would repeat indefinitely.

## Use your shipping tool

[Register only trusted plugins](../../../docs/reference/plugins.md#failures-and-trust).
They run in the app process and can read the question, available tool
definitions, and all public arguments and results of eligible lookups
from this turn.

[Build and install the local SDK and calculator](../../README.md#install-a-local-package)
from this checkout. Keep your existing model and lookup.

```js
import { createAgent } from '@agent-inside/core';
import { measurements } from '@agent-inside/plugins';

export function shipmentAgent(model, findShipments) {
  return createAgent({
    model,
    tools: { findShipments },
    plugins: [measurements({ dimensions: ['mass'] })],
  });
}
```

```python
from agent_inside import Agent
from agent_inside_measurements import measurements


def shipment_agent(model, find_shipments):
    return Agent(model, tools=[find_shipments], plugins=[measurements(dimensions=["mass"])])
```

Omit `plugins` to compare against the described tool alone. The calculator
makes no model call. A match adds input to the existing request. It leaves
the tool result, saved readings and MCP response unchanged. Filtering by
dimension limits which notes reach the model. It leaves read access unchanged.

| Ask about the same tool | Values in grams | Extra fact for the model |
| --- | --- | --- |
| What is the shipment mass in kilograms? | 1,250 | `1.25kg` |
| Is the shipment mass under 2 kg? | 1,250 | `mass(kg)<2: true` |
| What is the net shipment mass in kilograms? | 1,250 | None. The field does not specify net mass. |
| What is the shipment mass in kilograms? | 1,050 and 500 | None. Which shipment? |
| How much does each shipment weigh in kg? | 1,050 and 500 | `1.05kg` and `0.5kg`, in order |

Compare final answers on your own questions, including the ones the tool
cannot answer. A missing calculation leaves the ordinary model request
intact. It does not force the model to ask for clarification.

## Combine with an app plugin

The note `1.25kg` describes the shipment. It cannot establish its net
mass or whether a carrier accepts the parcel.

This calculator uses only [`beforeGenerate`](../../../docs/reference/plugins.md#hook-signatures)
(Python `before_generate`). It adds a note and leaves the final answer
to the model.

If your app shortens a lookup with `replacements`, keep item identifiers
and row order intact. The calculator uses the original readings, even
when registered after your plugin. The model receives the shorter view
and any notes that fit. An `afterGenerate` reviewer can check the draft
against those same original readings. The reviewer also sees a direct
`answer` from another plugin. Rejecting it lets the model answer instead.

## Check both questions offline

After installation, call the public hook with a sample lookup. The
agent normally supplies this data. Both examples print `1.25kg`, `mass(kg)<2: true`, followed
by `skipped` without a model, network connection or credentials.

Save as `check-mass.mjs` and run `node check-mass.mjs` with Node 24.

```js
import { measurements } from '@agent-inside/plugins'

const check = measurements({ dimensions: ['mass'] }).hooks.beforeGenerate
const mass = { type: 'integer', description: 'Shipment mass (g)' }
const tool = {
  name: 'findShipments', description: 'Look up a shipment', inputSchema: {},
  outputSchema: { type: 'object', properties: { mass } },
}
const getReads = () => [{ tool, args: {}, result: { mass: 1250 } }]

for (const question of [
  'What is the shipment mass in kilograms?',
  'Is the shipment mass under 2 kg?',
  'What is the net shipment mass in kilograms?',
]) {
  const changes = check({ question, step: 1, tools: [], answerOnly: true, getReads })
  const note = changes?.notes?.[0]?.text
  console.log(note ? JSON.parse(note).calculation.fact : 'skipped')
}
```

Save as `check_mass.py` and run `python check_mass.py` in the environment
where you installed the wheel.

```python
import json
from agent_inside import BeforeGenerateInput, PluginRead, PluginTool
from agent_inside_measurements import measurements

check = measurements(dimensions=["mass"]).hooks.before_generate
assert check is not None
mass = {"type": "integer", "description": "Shipment mass (g)"}
tool = PluginTool(
    name="find_shipments", description="Look up a shipment", input_schema={},
    output_schema={"type": "object", "properties": {"mass": mass}},
)
read = PluginRead(tool=tool, args={}, result={"mass": 1250})

for question in (
    "What is the shipment mass in kilograms?",
    "Is the shipment mass under 2 kg?",
    "What is the net shipment mass in kilograms?",
):
    ctx = BeforeGenerateInput(
        question=question,
        step=1, tools=(), answer_only=True, get_reads=lambda: (read,),
    )
    changes = check(ctx)
    note = changes["notes"][0]["text"] if changes else None
    print(json.loads(note)["calculation"]["fact"] if note else "skipped")
```

## Updating an earlier experimental app

Replace `unitConversion()` and `lengthComparison()` (or the intermediate
`measurementComparison()`) with one `measurements()` registration.
In Python, replace `unit_conversion()` and `length_comparison()` (or
`measurement_comparison()`). Install `agent-inside-measurements`
and import `measurements` from `agent_inside_measurements`. Remove both old
registrations. Code that inspects note IDs should now expect `measurements`.

If you previously enabled only one operation, the other can now run too.
One dimension filter applies to both. Test both question types before
combining different allowlists.

## Coverage and limits

Omit `dimensions` for length, mass, volume, duration and energy. A supplied
list must be nonempty and contain only distinct supported names.

| Dimension | Tool value | Question | Comparison |
| --- | --- | --- | --- |
| length | 1,200 mm | At least 120 cm? | true |
| mass | 1,250 g | Under 1.5 kg? | true |
| volume | 750 mL | At least 1 L? | false |
| duration | 90 s | Over 1.5 min? | false |
| energy | 1,500 Wh | At most 2 kWh? | true |

The plugin recognizes a limited set of English and Japanese questions.
It needs one matching public field. A second plausible field, missing
value or conversion requiring rounding can prevent a note for the entire
batch. A list keeps its row order. Totals, ranking, compound conditions and
business decisions are outside the scope of this plugin.

For example, a question about shipment mass can match both `Shipment mass (g)`
and `Mass (kg)`. The second label omits the subject, so the plugin skips the
calculation. Labeling that field `Item mass (kg)` distinguishes the two.
A generic `Mass (kg)` field alone cannot establish shipment mass either.

In the [comparison replay](../../../benchmark/partial-semantics/comparison/),
29 of 40 requested facts reached the hook output, with no extra facts on
40 controls. “Is there less than 1 L left?” missed “Remaining volume (mL)”.
The [earlier conversion prototype](../../../benchmark/partial-semantics/measurements.md#what-the-packages-actually-added)
supplied 3 of 32 requested conversions. These are separate scripted studies.
Neither measures final answer accuracy.

See the [questions](test/cases.json), [competing fields](test/choices.json)
and the [shared Rust implementation](runtime/mod.rs).
