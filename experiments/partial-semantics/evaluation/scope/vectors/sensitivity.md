# What if one annotation is wrong?

[Projection plan](protocol.md) · [Other six tasks](feature-plan.md) · [Live challenge](challenge.md)

**Complete matching can silently lose necessary evidence.** Even one
missing feature or edge is enough. In the other direction, extra edges
can pull in unrelated facts. Some similarity decisions recovered from a
missing annotation better than direct checks. None of these frequencies
estimate a production error rate.

## V3 and V4. Change one thing at a time

Keep all 18 original questions, text and reference sets. Include edits
to irrelevant records. Count variants missing at least one required
record. Parentheses count distinct questions with any such loss. The
three full-input orders always kept everything. A handoff restores full
input. The other controls are defined in the [protocol](protocol.md).

| Edit | Variants | Questions exposed | Direct | Direct + links | Checked Top 2 + links | Nearest 2 + links |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| None | 18 | 18 | 11 (11) | 0 (0) | 2 (2) | 2 (2) |
| Remove query feature | 38 | 18 | 15 (7) | 0 (0) | 3 (2) | 6 (5) |
| Remove record feature | 250 | 18 | 134 (13) | 17 (6) | 25 (6) | 22 (5) |
| Remove link | 66 | 17 | 43 (11) | 13 (8) | 17 (10) | 14 (9) |
| Add link | 514 | 18 | 301 (11) | 0 (0) | 10 (2) | 10 (2) |
| Reverse records and remap links | 18 | 18 | 11 (11) | 0 (0) | 2 (2) | 2 (2) |

- A partial match is dangerous. When one stock record loses a feature,
  another can still match. The handoff for no matches never fires.
- For the delivery address in V4 case 6, losing the link to the weekend
  prohibition also loses its country. Removing only the next link loses
  the country. One of the 18 questions had no link to remove.
- Direct + links retained unnecessary records in 209 of 514 link-addition
  variants, including full handoffs. This counts presence, not newly
  introduced extras or model errors. All source records are disclosable.
- Reversing source order can swap which record is lost even where counts
  stay fixed. None of these variants was submitted to the model.

## V1, V2 and V8. Can the best match decide?

For these and the next three tasks, the real request, contract and
answer stay fixed. A single extracted annotation is hidden from the
decision. Correct counts include appropriate handoffs. Parentheses show
choices where a handoff was required, a subset of errors. The audit
separates those from wrong targets and unnecessary handoffs.

| Task | Hidden from | Variants | Flat | Typed | Abstain on ties | Checked Top 2 | Direct |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| V1 | query | 24 | 10 (9) | 11 (9) | 16 (2) | 17 (0) | 17 (0) |
| V1 | catalog | 128 | 61 (52) | 73 (52) | 88 (37) | 96 (17) | 99 (14) |
| V2 | query | 21 | 7 (6) | 8 (6) | 13 (1) | 14 (0) | 14 (0) |
| V2 | catalog | 118 | 52 (38) | 66 (38) | 72 (26) | 88 (8) | 95 (8) |
| V8 | query | 31 | 12 (10) | 16 (10) | 20 (4) | 21 (1) | 21 (1) |
| V8 | catalog | 135 | 59 (46) | 71 (46) | 75 (42) | 101 (6) | 108 (6) |

Even direct checks inferred uniqueness when a competing candidate lost
a feature. On V1 case 3, hiding the booking object on the preview
leaves only the write matching an ambiguous cancellation. No tool ran.

**Ordering had a small benefit.** On all 28 intact catalog questions,
stop at the second compatible candidate or exhaust the list. All four
orders preserved all decisions. Cost below counts structural checks.
Both cosine orders also scored every candidate. This is no timing claim.

| Task | Catalog entries | Source | Reverse | Cosine | Reverse ties |
| --- | ---: | ---: | ---: | ---: | ---: |
| V1 | 39 | 36 | 38 | 35 | 35 |
| V2 | 35 | 32 | 34 | 31 | 31 |
| V8 | 35 | 33 | 35 | 33 | 33 |

## V5, V6 and V7. Where similarity wins

Entries count correct decisions, with false positives in parentheses.
The two 0.8 cutoffs are unchanged from the oracle study.

| Task | Hidden from | Variants | Flat ≥0.8 | Typed ≥0.8 | Typed =1 | Direct |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| V5 | left | 22 | 14 (1) | 10 (1) | 9 (0) | 18 (4) |
| V5 | right | 23 | 14 (1) | 10 (1) | 9 (0) | 15 (0) |
| V6 | left | 54 | 38 (16) | 44 (10) | 42 (0) | 42 (0) |
| V6 | right | 51 | 34 (17) | 40 (11) | 38 (1) | 38 (1) |
| V7 | observation | 54 | 27 (23) | 45 (5) | 39 (1) | 53 (1) |
| V7 | answer | 31 | 15 (12) | 27 (0) | 17 (0) | 19 (0) |

V6 typed similarity won on exact counts for both sides but wrongly
marked distinct records for deletion 10 and 11 times. Hiding a pending
status made a different receipt look identical even to a direct check.

V7 typed similarity recovered eight decisions missed by the direct
check when the answer extractor lost a feature. The direction reversed
on observation loss. In the original complete answer, hide B's currency
from the extractor. The resulting input is identical to the intact
incomplete answer in V7 case 6. One should pass and the other fail.
[Tests](features.test.mjs) verify both this collision and the receipt
example. Neither rule can resolve identical observations with different
truths. Preserve access to original evidence where this matters.

## Reproduce offline

Run here with Node 22 or 24. Each audit includes every variant, with
source IDs for joining back to [the fixtures](fixtures.mjs). Projection
indices always refer to the original order.

```sh
node faults.mjs
node faults.mjs audit > projections.jsonl
node features.mjs
node features.mjs audit > omissions.jsonl
node features.mjs ordering > ordering.jsonl
```
