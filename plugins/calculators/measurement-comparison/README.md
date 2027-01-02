# Check whether a measurement meets a limit

A rope measures 135 cm end to end. Only **120 cm is usable**. A customer
needs at least 120 cm of usable rope. Should you include it?

| What the customer asks for | Correct answer | Why |
| --- | --- | --- |
| At least 120 cm of usable rope | Yes | Exactly 120 cm qualifies. |
| Over 120 cm of usable rope | No | Exactly 120 cm falls short. |
| Over 120 cm in total | Yes | The full rope measures 135 cm. |

If the agent recommends this rope for **over** 120 cm of usable length,
it might have used the total length or counted equality as “over”.
**Fix the field descriptions first.** If the model still mishandles
the comparison, the experimental `measurement-comparison` plugin can calculate
the result locally.

## What it compares

Each row gets a separate comparison against one threshold. The Rust
calculator compares the values on a common scale without rounding.
For example, 61 seconds exceeds one minute even though the conversion
to minutes produces a repeating decimal. You can install this calculator
on its own. Use [unit conversion](../unit-conversion/) for questions
that ask for a value in another unit.

| Dimension | Reading | Question | Result |
| --- | --- | --- | --- |
| length | 1,200 mm | At least 120 cm? | true |
| mass | 1,250 g | Under 1.5 kg? | true |
| volume | 750 mL | At least 1 L? | false |
| duration | 90 s | Over 1.5 min? | false |
| energy | 1,500 Wh | At most 2 kWh? | true |

All five dimensions are enabled by default. To compare only mass and
volume, use `measurementComparison({ dimensions: ['mass', 'volume'] })`
or `measurement_comparison(dimensions=["mass", "volume"])`.

The question still needs to identify one measurement. With both
`Capacity (mL)` and `Remaining volume (mL)`, “Is the capacity at least
1 L?” selects capacity. “At least 1 L?” leaves the choice open and gets
no note. For the four dimensions beyond length, a named subject needs
to match the schema label after limited grammatical normalization.
For example, “Does the gross weight exceed 1000 g?” can match
`Gross weight (kg)`. A lookup returning only `Net weight (kg)` gets no
note for that question. A unit alone cannot disambiguate a named subject.
Totals across rows,
rankings and compound filters are outside the scope of this plugin.

## Make the two lengths clear in the tool

Suppose `readRope` returns `{"total":1350,"usable":120,"price":8}`. The
warehouse stores total length in millimeters and usable length in
centimeters. Keep the values and the rest of the record.

**TypeScript** · Describe both measurements in the
[Zod output schema](../../../docs/typescript/tools.md#describe-ambiguous-output-fields).

```diff
- total: z.int(),
- usable: z.int(),
+ total: z.int().describe('Total length of the rope (mm)'),
+ usable: z.int().describe('Usable length of the rope (cm)'),
```

**Python** · In the [public return type](../../../docs/python/tools.md#describe-ambiguous-output-fields)
of `read_rope`, use `Annotated` from `typing` and `Field` from `pydantic`.

```diff
- total: int
- usable: int
+ total: Annotated[int, Field(description="Total length of the rope (mm)")]
+ usable: Annotated[int, Field(description="Usable length of the rope (cm)")]
```

Try the three questions above with the tool alone. Change `usable` to
119, then 121, keeping `total` fixed. If the answers follow the right
field and switch at the right point, **skip the plugin**.

If the app already checks a cut against stock, waste allowances or minimum
order sizes, expose that decision through the tool. A length comparison
alone cannot promise a customer that a cut is available.

## Why try a calculator?

In a [live test of field descriptions](../../../benchmark/partial-semantics/measurements.md#describe-the-reading-first),
Terra saw an opening of `1.28` and withheld both answers. Adding meters
to the tool definition was enough to get “no” for **wider than 128 cm**
and “yes” for **at least 128 cm**. No plugin ran.

Other errors survived a clear label. In an [earlier cord experiment](../../../benchmark/partial-semantics/measurements.md#what-a-calculation-changed),
the model twice selected an extra roll for a 120 cm cut despite seeing the
unit. Adding `120 cm = 1200 mm` fixed both attempts. That experiment tested
a conversion. It did not measure this package's comparisons.

**Coverage is narrow.** In a separate [scripted test of the earlier package](../../../benchmark/partial-semantics/measurements.md#what-the-packages-actually-added),
it supplied **10 of 32** expected calculations, missed 22 and stayed
silent on all 32 controls. It handled “Is the usable length less than
72 cm?” but missed “Is the cord at least 90 cm long from end to end?”
That check measured what reached a scripted model. We have no live
accuracy or speed estimate for this package.

The [five-dimension hook replay](../../../benchmark/partial-semantics/comparison/)
reproduced the same 10 length checks. On a separate small panel, the plugin
supplied 5 of 8 requested length calculations and 6 of 8 in each of
the other four dimensions. It skipped all 40 controls. The repeated question patterns limit what these rates tell
us about other apps.

## Try it with the existing tool

[Register only trusted plugins](../../../docs/reference/plugins.md#failures-and-trust).
They run in the app process and can read the question, available tool
definitions, and all public arguments and results of eligible lookups
from this turn.

[Build and install the local SDK and calculator](../../README.md#install-a-local-package)
from this checkout. Keep your existing
model and lookup.

```js
import { createAgent } from '@agent-inside/core';
import { measurementComparison } from '@agent-inside/plugins';

export function ropeAgent(model, readRope) {
  return createAgent({ model, tools: { readRope }, plugins: [measurementComparison()] });
}
```

```python
from agent_inside import Agent
from agent_inside_measurement_comparison import measurement_comparison


def rope_agent(model, read_rope):
    return Agent(model, tools=[read_rope], plugins=[measurement_comparison()])
```

The model gets the original record and, when the calculator can match a
single measurement, an extra fact for each row. It still chooses the final
answer. The calculation uses no extra model call. It leaves the tool
result, saved readings and MCP response unchanged.

| Question with `usable` back at 120 | Extra fact for the model |
| --- | --- |
| Is the usable length of the rope at least 120 cm? | `usable(cm)>=120: true` |
| Is the usable length of the rope over 120 cm? | `usable(cm)>120: false` |
| Is the total length of the rope over 120 cm? | `total(cm)>120: true` |
| Which ropes are at least 120 cm long? | None. Both lengths are plausible. |
| Is the combined length over 120 cm? | None. The calculator checks individual readings. |

Omit `plugins` to repeat the test with the same model and tool. Compare
the final answers, especially when a question leaves the choice of length
open. Skipping a calculation does not force the model to clarify.

## Combine with an app plugin

The note `usable(cm)>120: false` describes one rope. It cannot establish
which alternatives are in stock or whether to add one to an order.

This calculator uses only [`beforeGenerate`](../../../docs/reference/plugins.md#hook-signatures)
(Python `before_generate`). It adds a note and leaves the final answer
to the model.

If your app shortens a lookup with `replacements`, keep item identifiers
and row order intact. The calculator uses the original readings, even
when registered after your plugin. The model receives the shorter view
and any notes that fit. An `afterGenerate` reviewer can check the draft
against those same original readings. A direct `answer` from another
plugin bypasses model generation and draft review.

## Check the boundary offline

After installation, call the public hook with a sample lookup. The
agent normally supplies this data. Both examples print `usable(cm)>=120: true`
followed by `usable(cm)>120: false` without a model or credentials.

Save as `check-length.mts` and run `node check-length.mts` with Node 24.

```ts
import { measurementComparison } from '@agent-inside/plugins'

const check = measurementComparison().hooks.beforeGenerate
if (!check) throw new Error('Missing comparison hook')
const properties = {
  total: { type: 'integer', description: 'Total length of the rope (mm)' },
  usable: { type: 'integer', description: 'Usable length of the rope (cm)' },
} as const
const tool = {
  name: 'readRope', description: 'Measure a rope', inputSchema: {},
  outputSchema: { type: 'object', properties },
} as const
const getReads = () => [{ tool, args: {}, result: { total: 1350, usable: 120 } }]

for (const bound of ['at least', 'over']) {
  const question = `Is the usable length of the rope ${bound} 120 cm?`
  const changes = check({ question, step: 1, tools: [], answerOnly: true, getReads })
  const note = changes?.notes?.[0]?.text
  console.log(note ? JSON.parse(note).calculation.fact : 'skipped')
}
```

Save as `check_length.py` and run `python check_length.py` in the
environment where you installed the wheel.

```python
import json
from agent_inside import BeforeGenerateInput, PluginRead, PluginTool
from agent_inside_measurement_comparison import measurement_comparison

check = measurement_comparison().hooks.before_generate
assert check is not None
properties = {
    "total": {"type": "integer", "description": "Total length of the rope (mm)"},
    "usable": {"type": "integer", "description": "Usable length of the rope (cm)"},
}
tool = PluginTool(
    name="read_rope", description="Measure a rope", input_schema={},
    output_schema={"type": "object", "properties": properties},
)
read = PluginRead(tool=tool, args={}, result={"total": 1350, "usable": 120})

for bound in ("at least", "over"):
    ctx = BeforeGenerateInput(
        question=f"Is the usable length of the rope {bound} 120 cm?",
        step=1, tools=(), answer_only=True, get_reads=lambda: (read,),
    )
    changes = check(ctx)
    note = changes["notes"][0]["text"] if changes else None
    print(json.loads(note)["calculation"]["fact"] if note else "skipped")
```

## What the tests cover

- The calculator recognizes some English and Japanese questions. It
  skips negation, corrections and unrelated measurements. When two
  fields plausibly match, this calculator declines to add a note.
- For “Which rolls can supply a continuous 120 cm piece?”, a field named
  `remaining` described as `Remaining roll length (mm)` can turn 850 mm
  into `remaining=85cm`. A roll's original length says nothing about how
  much is left, so it cannot support that calculation.
- The [examples](test/cases.json), [field choices](test/choices.json)
  and [Rust tests](runtime/tests.rs) include near misses such as a
  correction from length to diameter. The [TypeScript](test/typescript.mts)
  and [Python](test/python.py) checks use the installed packages. The
  [agent checks](../../README.md#build-and-check) verify which facts reach
  the next model request.
