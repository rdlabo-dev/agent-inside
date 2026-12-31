# Exact unit conversion

Start with your existing lookup. Describe the quantity and its unit once in
the public output schema, for example `Shipment mass (g)`. Keep the shipment
name, price and other fields in the same result. Try the questions your
customers ask. If the model already converts the measurements reliably,
there is nothing to install.

If it still gets the arithmetic wrong, add `unit-conversion` to that agent.
The calculator uses the existing field descriptions. It needs no new tool,
field mapping, prompt or model call. It adds a short calculation to the
next model request and leaves the public tool result unchanged.

## Try the same lookup

Follow the [local build instructions](../../README.md#build-and-check).
From the repository root, build just this calculator.

```sh
npm run build:plugin -- unit-conversion
```

Install the local `@agent-inside/unit-conversion` tarball for TypeScript
or the `agent-inside-unit-conversion` wheel for Python alongside the
matching SDK version from this checkout. Each package includes its
conversion runtime. Pass in the model and shipment tool you already use.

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

For a lookup that exposes `mass` as `Shipment mass (g)`, check what the model
receives on the next step.

| Question | Readings in grams | Added facts |
| --- | --- | --- |
| What is the shipment mass in kilograms? | 1,250 | `1.25kg` |
| What is the net shipment mass in kilograms? | 1,250 | None. The schema does not specify net mass. |
| What is the shipment mass in kilograms? | 1,050 and 500 | None. The shipment is ambiguous. |
| What is the mass of each shipment in kilograms? | 1,050 and 500 | `1.05kg` and `0.5kg`, in order |
| How much does each shipment weigh in kg? | 1,050 and 500 | `1.05kg` and `0.5kg`, in order |
| What is the mass of each shipment in kilograms? | 1,050 and a missing value | None for either shipment. |

The calculator recognizes a limited set of English and Japanese questions.
It matches “How wide is the workbench in meters?” with `Width of the workbench
(cm)`. It keeps the subject and qualifiers, so asking how tall the workbench
is cannot use its width. It skips comparisons, corrections and requests for
a past observation from a current reading. It can convert reported daily
consumption but cannot derive a daily rate from a total.

If the schema also contains `Shipment Mass (kg)`, both descriptions match.
The host skips the calculation before passing either value to the calculator.
An existing kilogram reading may already reflect a rounding policy. Product
codes and SI symbols keep their case. Ordinary words in `Shipping Box Weight`
also match “shipping box weight”. “Mass Of The Shipment” and “Mass of the
shipment” compete even if one source is already in the requested unit.

A shorter label such as `Mass (kg)` also competes when the question asks
about a shipment. Even on its own it cannot confirm which object was weighed.
The calculator skips that conversion. The same applies to `重量（kg）`
when the question names a product.

A Japanese question about the product in a box cannot use the weight of
the box. The calculator accepts a packaging qualifier such as `梱包込み`
before or after the subject, but keeps the order of two object names.

Multiple readings require an explicit request such as “each”, “各” or
“それぞれ”. For example, “それぞれの商品は何グラム？” can use `商品の重さ（kg）`.
It cannot use `商品の総重量（kg）`. A request in centimeters alone would
leave the choice of width, length and height open. Each conversion must
be exact from the public value.
One second expressed in minutes would require rounding, so the entire
batch is skipped.

## Check one conversion offline

After installation, run either example in your app without a model or API
key. Each passes one public reading directly to the calculator. The agent
normally prepares that input from the tool result.

```js
import { unitConversion } from '@agent-inside/unit-conversion';

const convert = unitConversion({ dimensions: ['mass'] });
const reading = { field: 'mass', description: 'Shipment mass (g)', values: ['1250'] };
const facts = convert.provideReadFacts({ ...reading, question: 'What is the shipment mass in kilograms?' });
console.log(facts?.[0]); // 1.25kg
```

```python
from agent_inside import ReadMeasurement
from agent_inside_unit_conversion import unit_conversion

convert = unit_conversion(dimensions=["mass"])
reading = ReadMeasurement("What is the shipment mass in kilograms?", "mass", "Shipment mass (g)", ("1250",))
facts = convert.provide_read_facts(reading)
print(facts[0] if facts else None)  # 1.25kg
```

Change the question to “What is the net shipment mass in kilograms?”
Both versions skip the calculation because the description omits “net”.

## Optional limits and checks

The offline examples limit calculations to mass. Omitting `dimensions` enables
`length`, `mass`, `volume`, `duration` and `energy`. The factory copies the
selection and rejects empty lists, duplicates, unknown names and null.
The limit controls calculations only. Install trusted code.

The [offline panel](test/cases.json) for this calculator has 54 cases. Of these,
26 expect a calculation with 32 facts in total and 28 expect a skip. The
[20 field selection cases](test/choices.json) check which values reach the calculator.
The [shared checks](../../README.md#build-and-check) also exercise every
dimension setting against all five quantities in the installed
[TypeScript](test/typescript.mts) and [Python](test/python.py) packages.
They use a scripted model and do not measure live accuracy, tokens or latency.

Both factories use the same [Rust conversion logic](runtime/mod.rs) and
[unit tests](runtime/tests.rs). The [TypeScript](sdk/typescript/index.ts)
and [Python](sdk/python/__init__.py) entry points validate the optional
dimension filter. Both packages use the ID `unit-conversion`.
