# Does a measurement comparison produce the right note?

Run from the repository root after [setup](../../../CONTRIBUTING.md#build-and-check).

```sh
npm run build:plugin
.venv/bin/python benchmark/partial-semantics/comparison/replay.py
```

The replay unpacks the local npm archive and Python wheel into a temporary
directory. Both public hooks see the same question and one fresh tool result.
No model runs. The [per-question results](results.csv) record the field and
fact from each SDK. A correct calculation requires both to match exactly.
A note on a control counts as a false positive, even if the arithmetic
is right. An absent note on a requested comparison counts as a miss.

| Panel | Correct calculations | Misses | Wrong calculations | False positives on controls |
| --- | ---: | ---: | ---: | ---: |
| Length | 5/8 | 3 | 0 | 0/8 |
| Mass | 6/8 | 2 | 0 | 0/8 |
| Volume | 6/8 | 2 | 0 | 0/8 |
| Duration | 6/8 | 2 | 0 | 0/8 |
| Energy | 6/8 | 2 | 0 | 0/8 |
| Earlier length panel, separate replay | 10/32 | 22 | 0 | 0/32 |

**Scope.** [The new panel](panel.json) uses hand-written Japanese and
English prompts. Each row contains the description of field `n`, its
numeric value, the question and an optional expected fact. The one-based
row position within each dimension is the ID. Rows 1–8 ask for a comparison.
Rows 9–16 test the wrong subject, compound conditions, negation, aggregation,
a second subject mismatch, missing units, ranking and incompatible dimensions.

Sharing question framing across dimensions recovered row 7 in mass,
volume, duration and energy. Each already named the field exactly.
This brings the panel from 25/40 to 29/40 requested facts with no
notes on 40 controls. These prompts informed the change.

Every dimension missed rows 4 and 8. Length also missed row 7.
For example, “Is there less than
1 L left?” did not match “Remaining volume (mL)”. The first question
in each group is a bare threshold with just one candidate. With multiple
candidates the [field-selection tests](../../../plugins/calculators/measurement-comparison/test/choices.json)
also check that the plugin abstains or selects the named field.

These are repeated patterns with small denominators. The rates do not
estimate final answer accuracy or establish equal coverage across domains.
A zero count on eight controls leaves considerable uncertainty.

**Historical check.** The replay reads the 64 `length-facts` records from
[the earlier data](../measurement-cases.csv) without editing their labels.
All field/fact pairs, including absences, matched the original observations.
The earlier study measured model requests. This replay measures hook output
before request limits. The panels share some wording and are reported
separately. TypeScript and Python returned identical notes on all 144 rows.
