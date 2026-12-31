# Convert measurements to the requested unit

“What is the shipment mass in kilograms?” Your lookup returns `{"mass":1250}`.
The warehouse records grams, so the answer is **1.25 kg**. The number
alone gives the model no way to tell.

**Start with the tool.** If the model knows the unit but still moves the
decimal point to the wrong place, try the experimental `unit-conversion`
plugin. It calculates `1.25kg` locally and adds it to the model's next
request alongside the original reading. The model still writes the answer.

## Tell the model what 1250 means

If `mass` always means shipment mass in grams, change just that field in
your public output. Keep the lookup and the value it returns.

**TypeScript** · In the [Zod output schema](../../../docs/typescript/tools.md#describe-ambiguous-output-fields)
of `findShipments`, describe the number.

```diff
- mass: z.int(),
+ mass: z.int().describe('Shipment mass (g)'),
```

**Python** · In the [public return type](../../../docs/python/tools.md#describe-ambiguous-output-fields)
of `find_shipments`, use `Annotated` from `typing` and `Field` from `pydantic`.

```diff
- mass: int
+ mass: Annotated[int, Field(description="Shipment mass (g)")]
```

Ask for kilograms again, then ask for the **net** mass. The first answer
should be 1.25 kg. The second should explain that the record does not say
whether packaging is included. If both work reliably, **stop here**.

If the unit varies by shipment, return it on each row. This calculator
requires a fixed unit in the field description. If your app already
calculates billable weight or rounds for a carrier, expose that result
directly. Converting units cannot establish what a carrier will charge.

## Why try a calculator?

In a [live comparison](../../../benchmark/partial-semantics/measurements.md#describe-the-reading-first),
one tool returned a parcel weight of 1.875. Asked for grams, Luna answered
`1.875` and Terra withheld the answer. Adding `kg` to the description got
`1875` from both. No plugin ran.

Across 112 questions per model, adding the unit raised the number of
decisions consistent with the available evidence from 33 to 100 on Luna
and 96 to 110 on Terra. Luna also made one more prohibited lookup. Keep
access checks in your app.

Even a correct label can leave arithmetic to the model. An
[earlier prototype](../../../benchmark/partial-semantics/measurements.md#what-a-calculation-changed)
added a conversion to the description on length tasks. Correct answers
rose from 27 to 30 in 32 trials, with 162 more tokens overall.

**Coverage is narrow.** In a separate [check of this package](../../../benchmark/partial-semantics/measurements.md#what-the-packages-actually-added),
it supplied the expected conversion on **3 of 32** requests, missed 29 and
stayed silent on all 32 controls. It converted a 1,650 mL reservoir to
`1.65L` but missed “How long is this trim in meters? I need to mark it out
on the floor.” That check measured what reached a scripted model. We have
no live accuracy or speed estimate for this package.

## Try the same lookup

Use a read-only agent. The SDK skips calculations on turns that offer
actions, include files or screen context, or request a typed reply.

[Build and install the local SDK and calculator](../../README.md#install-a-local-package)
from this checkout with `name=unit-conversion`. Keep your existing
model and lookup.

```js
import { createAgent } from '@agent-inside/core';
import { unitConversion } from '@agent-inside/unit-conversion';

export function shipmentAgent(model, findShipments) {
  return createAgent({ model, tools: { findShipments }, plugins: [unitConversion()] });
}
```

```python
from agent_inside import Agent
from agent_inside_unit_conversion import unit_conversion


def shipment_agent(model, find_shipments):
    return Agent(model, tools=[find_shipments], plugins=[unit_conversion()])
```

Omit `plugins` to compare against the described tool alone. The calculator
makes no model call. A match adds input to the existing request. It leaves
the tool result, saved readings and MCP response unchanged. Use trusted
code only. A plugin can see the question, public field descriptions and
the selected readings.

| Ask about the same tool | Values in grams | Extra fact for the model |
| --- | --- | --- |
| What is the shipment mass in kilograms? | 1,250 | `1.25kg` |
| What is the net shipment mass in kilograms? | 1,250 | None. The field does not specify net mass. |
| What is the shipment mass in kilograms? | 1,050 and 500 | None. Which shipment? |
| How much does each shipment weigh in kg? | 1,050 and 500 | `1.05kg` and `0.5kg`, in order |

Compare final answers on your own questions, including the ones the tool
cannot answer. A missing calculation leaves the ordinary model request
intact. It does not force the model to ask for clarification.

## Check one conversion offline

After installation, run either example without a model or credentials.
These small checks call the calculator directly. During an agent run the
SDK supplies the readings and checks whether more than one field matches.

Save as `check-mass.mjs` and run `node check-mass.mjs` with Node 24.

```js
import { unitConversion } from '@agent-inside/unit-conversion'

const convert = unitConversion({ dimensions: ['mass'] })
const reading = { field: 'mass', description: 'Shipment mass (g)', values: ['1250'] }
for (const kind of ['shipment', 'net shipment']) {
  const question = `What is the ${kind} mass in kilograms?`
  console.log(convert.provideReadFacts({ question, ...reading })?.[0] ?? 'skipped')
}
```

Save as `check_mass.py` and run `python check_mass.py` in the environment
where you installed the wheel.

```python
from agent_inside import ReadMeasurement
from agent_inside_unit_conversion import unit_conversion

convert = unit_conversion(dimensions=["mass"])
for kind in ("shipment", "net shipment"):
    question = f"What is the {kind} mass in kilograms?"
    reading = ReadMeasurement(question, "mass", "Shipment mass (g)", ("1250",))
    facts = convert.provide_read_facts(reading)
    print(facts[0] if facts else "skipped")
```

Both print `1.25kg` followed by `skipped`.

## Optional limits and checks

- The offline examples limit calculations to mass. Omit `dimensions` for
  `length`, `mass`, `volume`, `duration` and `energy`. A supplied list must
  be nonempty and contain only distinct supported names.
- The calculator recognizes some English and Japanese requests. It skips
  comparisons and corrections. It needs a single matching field and an
  exact result for every requested reading. One second in minutes would
  require rounding, so the entire batch is skipped.
- A second `Shipment mass (kg)` field may contain an official rounded value.
  When both fields match, the SDK passes neither value to the calculator.
  A shorter label such as `Mass (kg)` can also make the choice ambiguous.

See the [54 examples](test/cases.json), [20 field choices](test/choices.json)
and [Rust implementation](runtime/mod.rs). The [TypeScript](test/typescript.mts)
and [Python](test/python.py) checks exercise the same installed package
behavior and dimension filters. The shared [agent checks](../../README.md#build-and-check)
verify which facts reach the model.
