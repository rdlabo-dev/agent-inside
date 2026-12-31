# Check whether a length meets a limit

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
the comparison, the experimental `length-facts` plugin can calculate
the result locally.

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

**Coverage is narrow.** In a separate [check of this package](../../../benchmark/partial-semantics/measurements.md#what-the-packages-actually-added),
it supplied **10 of 32** expected calculations, missed 22 and stayed
silent on all 32 controls. It handled “Is the usable length less than
72 cm?” but missed “Is the cord at least 90 cm long from end to end?”
That check measured what reached a scripted model. We have no live
accuracy or speed estimate for this package.

## Try it with the existing tool

Use a read-only agent. The SDK skips calculations on turns that offer
actions, include files or screen context, or request a typed reply.

[Build and install the local SDK and calculator](../../README.md#install-a-local-package)
from this checkout with `name=length-facts`. Keep your existing
model and lookup.

```js
import { createAgent } from '@agent-inside/core';
import { lengthFacts } from '@agent-inside/length-facts';

export function ropeAgent(model, readRope) {
  return createAgent({ model, tools: { readRope }, plugins: [lengthFacts()] });
}
```

```python
from agent_inside import Agent
from agent_inside_length_facts import length_facts


def rope_agent(model, read_rope):
    return Agent(model, tools=[read_rope], plugins=[length_facts()])
```

The model gets the original record and, when the calculator can match a
single length, an extra fact for each row. It still chooses the final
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
Use trusted plugins only. They can see the question, public field
descriptions and selected readings.

## Check the boundary offline

After installation, try one public reading without a model,
network connection or credentials. Both examples print `usable(cm)>=120: true`
followed by `usable(cm)>120: false`. These examples call the calculator
directly. During an agent run the SDK supplies the readings and checks
whether more than one field matches.

Save the TypeScript example as `check-length.mts` and run
`node check-length.mts` with Node 24.

```ts
import { lengthFacts } from '@agent-inside/length-facts';

const check = lengthFacts();
const reading = { field: 'usable', description: 'Usable length of the rope (cm)', values: ['120'] };
for (const bound of ['at least', 'over']) {
  const question = `Is the usable length of the rope ${bound} 120 cm?`;
  console.log(check.provideReadFacts({ question, ...reading })?.[0]);
}
```

Save the Python example as `check_length.py` and run `python check_length.py`
in the environment where you installed the wheel.

```python
from agent_inside import ReadMeasurement
from agent_inside_length_facts import length_facts

check = length_facts()
for bound in ("at least", "over"):
    question = f"Is the usable length of the rope {bound} 120 cm?"
    reading = ReadMeasurement(question, "usable", "Usable length of the rope (cm)", ("120",))
    facts = check.provide_read_facts(reading)
    print(facts[0] if facts else None)
```

## What the tests cover

- The calculator recognizes some English and Japanese questions. It
  skips negation, corrections and unrelated measurements. When two
  fields plausibly match, the SDK sends neither value to the calculator.
- For “Which rolls can supply a continuous 120 cm piece?”, a field named
  `remaining` described as `Remaining roll length (mm)` can turn 850 mm
  into `remaining=85cm`. A roll's original length says nothing about how
  much is left, so it cannot support that calculation.
- The [51 examples](test/cases.json), [18 field choices](test/choices.json)
  and [Rust tests](runtime/tests.rs) include near misses such as a
  correction from length to diameter. The [TypeScript](test/typescript.mts)
  and [Python](test/python.py) checks use the installed packages. The
  [agent checks](../../README.md#build-and-check) verify which facts reach
  the next model request.
