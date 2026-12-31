# Check a length against a limit

Start with the lookup your app already uses. Describe each public number and
its unit in the output schema. For example, a rope lookup might return this
record.

| Field | Description | Value |
| --- | --- | ---: |
| `total` | Total length of the rope (mm) | 1350 |
| `usable` | Usable length of the rope (cm) | 120 |
| `price` | Price (USD) | 8 |

Try asking whether the usable length is **at least** 120 cm, then whether
it is **over** 120 cm. If your agent handles both questions reliably, keep
the lookup as it is. If it misses the boundary, try the local calculator
on the same examples.

## Try it with the existing tool

Build the [local archives](../../README.md#run-the-experiment) and install
them with this checkout's SDK. Keep the same model, tool definition and
access checks. Enable the calculator only on the agent that needs it.

```js
import { createAgent } from '@agent-inside/core';
import { lengthFacts } from '@agent-inside/plugins';

export function ropeAgent(model, readRope) {
  return createAgent({ model, tools: { readRope }, plugins: [lengthFacts()] });
}
```

```python
from agent_inside import Agent
from agent_inside_plugins import length_facts


def rope_agent(model, read_rope):
    return Agent(model, tools=[read_rope], plugins=[length_facts()])
```

The calculator checks the question against public field descriptions before
seeing the selected values. Only install code you trust with the question
and those readings. The model receives the original record and, when one
field matches, a fact for each row read during the current read-only turn.

| Question | Extra fact for the example |
| --- | --- |
| Is the usable length of the rope at least 120 cm? | `usable(cm)>=120: true` |
| Is the usable length of the rope over 120 cm? | `usable(cm)>120: false` |
| 全長は120cm以上ですか？ | `total(cm)>=120: true` |
| Which ropes have a usable length of at least 120 cm? | `usable(cm)>=120: true` |
| Which ropes are at least 120 cm long? | None. Both lengths fit the question. |
| Is the combined length over 120 cm? | None. Each reading describes one object. |

The same rule applies to Japanese descriptions. Suppose a tool reports
`ロープの全長（mm）` and `ロープ有効長（mm）`. Asking
`全長が120cm以上のロープを教えて` compares the total for each rope.
`どのロープが120センチ以上？` leaves both plausible, so the model receives
the ordinary tool result without a calculation.

The same ambiguity remains if a description omits the object, as in
`有効長（mm）`, or uses a different article, as in `Usable length of a rope`.
If both fields remain plausible, the SDK stops before sending either value
to the calculator. Even on its own, an incomplete description cannot support
a comparison that specifically names the missing object or kind of length.

For a cutting request, both the question and measurement must identify
the roll. For example, “Which rolls can supply a continuous 120 cm piece?”
can use `Remaining roll length (mm)`. A reading of 850 mm yields
`remaining=85cm` for a field named `remaining`. The app still determines
availability and which objects the readings describe. The calculation
uses no extra model call and leaves the tool result and saved history intact.

## What the tests cover

The recognizer accepts a limited set of English and Japanese questions.
It skips negation, corrections, multiple clauses and unrelated measurements.
For example, it skips a diameter check on a 120 cm piece. It also misses
valid requests with a separate introductory sentence. A previous version
carried a length past a correction to diameter even without punctuation.
The [regressions](tests.rs) include that failure and contrast total, usable
and end-to-end measurements.

The original 21 [offline cases](cases.json) expected 14 notes across 10
questions. Three now produce no note.

- In `unobserved` the calculator added `ホースの全長(mm), 有効長は未記載`.
  One total length cannot establish whether another field reports usable length.
- In `piece-en` and `piece-ja` it gave `length=120cm` based on total cable
  length. That does not tell us how much remains on a roll. The same rule
  could even give `desk=140cm` for a question about rolls. Bare sizes and
  cutting requests without an identified roll also skip the conversion.

The first revision expected 19 notes across 13 of 30 questions. Review
also found that the shorter label `ロープ有効長` could disappear from the
candidate set and leave only total length. Both spellings now compete.
A second issue hid a matching field when its key contained a hyphen.
Whether a key can be printed in a comparison no longer determines which
measurements compete.
An explicit comparison works even when the units match. A conversion
that would repeat the given value still adds nothing.

The expanded 51 cases expect 41 notes across 24 questions and no notes for
27 questions. Additional [competing fields](choices.json) check which values
reach the calculator. The [Node](test.mjs) and [Python](test.py) checks exercise
the installed calculators without a model. The shared replay checks what
a scripted model receives. These checks leave live answer quality, token
use and latency unmeasured.
