# Sensitivity to a wrong interpretation

These are **offline interventions**. No provider received corrupted prompts.
The first analysis reuses observed G1 replies. The second stops at an
individual local decision.

```sh
node --test noise.test.mjs
node noise.mjs results/original.jsonl > noise-g1.csv
node noise-types.mjs | diff - noise-types.csv
node noise-types.mjs audit
```

## What if the room question bypasses generation?

[noise.mjs](noise.mjs) uses the [interval evaluator](../scope/probe.mjs)
and a three-valued conjunction. All 4,320 clean decisions match the original
labels. This assumes correct observations and a fixed T/F/U answer contract.

Each input with an observed original G1 reply has three possible paths.

- A correct interpretation returns the local result.
- A misreading replaces *all*, *none* or *exactly one* with *some*, replaces
  *some* with *all*, or drops the second binding condition. The alternative
  `undefined` control detects all those mistakes and falls back instead.
- No interpretation replays the same input's recorded model reply and tokens,
  including failures. Missing responses contribute to neither arm.

Precision `p` is the fraction of supplied interpretations that are correct.
Recall `r` is the fraction of all inputs receiving a correct interpretation.
Thus offer rate is `r/p`. We test 99% precision at 40% and 20% recall, plus
full coverage with 0%, 1%, 5%, 10% and 20% errors.

The CSV gives exact expectations under uniform random assignment, including
fractional counts. The second assignment concentrates the same error mass
on conjunction, negative and exact-count questions first, then simple
quantifiers. Within each tier aliases come first. Ties split the remaining
probability. These strata assume syntactic difficulty without consulting
model scores. Concentration can hurt less if some misreadings often preserve
answers. The offer probability stays uniform.

Counts and token costs sum over the `n` observed inputs. A new overclaim
changes an unresolved proposition from U or an invalid response to T or F.
The paired change in percentage points and its descriptive 95% interval
resample five operation clusters 4,000 times, weighting them equally and
grouping all states, formats and languages. A partial file gives preliminary
estimates. Local replies use zero provider tokens. No latency gain was measured.

`allWrong` counts successes with every interpretation corrupted.
`uniformBreakEven` is the minimum precision for equal expected mean success
under uniform assignment and positive coverage, assuming perfect clean
decisions. It equals `max(0, (base − allWrong)/(n − allWrong))` or zero when
every corruption preserves the answer. Even 99% precision can introduce
new overclaims. An average gain alone cannot justify adoption.

## Which mistakes survive local checks?

[noise-types.mjs](noise-types.mjs) keeps the question, observed records
and grading target fixed. It changes one semantic choice per case.
[Paired counts](noise-types.csv) cover 360 interventions per split. The
two splits use related structures with four language realizations. Counts
match across splits. Each row reports one split.

| Decision | Intervention | Incorrect local decisions | Fallback, clean → corrupt |
| --- | --- | ---: | ---: |
| Graph proposition | Drop negation | 8/8 | 0 → 0 |
| Graph proposition | Wrong target, missing condition, wrong two-hop referent, reversed roles or swapped times | 4/8 each | 0 → 0 each |
| N calculation | Substitute previous time or reverse payer and recipient | 8/8 each | 0 → 0 each |
| N calculation | Treat estimated duration as confirmed | 8/8 | 4 → 0 |
| N calculation | Bind an unspecified group to the first name | 4/4 | 4 → 0 |
| P5 after history | Shift the requested day to the day before | 32/100 | 60 → 8 |
| R6 | Omit the first allowed distinguishing attribute | 0/100 | 36 → 44 |
| Q6 first recommendation | Assume the first missing selector is zero | 16/84 | 4 → 4 |

Clean local decisions met the tested condition when issued. A fallback
leaves the next step unscored. At any uniform error rate `e`, the expected
number of incorrect local decisions at full coverage is `e × corruptError`.
At precision `p` and recall `r` multiply `corruptError` by `r × (1 − p)/p`.
Returning `undefined` on every error prevents those local mistakes, with
the ordinary path still to run.

For Q6 the error is a recommendation to stop while compatible rows still
give different answers. No unasked preference enters this check. For R6
success requires a valid public label and the requested value. For P5 we
score a direct response after history, including incorrect deferral.
For N and G we score the computation. A later model might override that
result. These are different endpoints and must not be pooled.

Dropping negation and treating estimates as confirmed were particularly
dangerous. The latter produced a definite 50 minutes even in the four cases
with no confirmed value. Omitting an attribute cost coverage on R6 because
the uniqueness check remained. These interventions cannot rank the
prevalence of mistakes or predict unobserved model replies.
