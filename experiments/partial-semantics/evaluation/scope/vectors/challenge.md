# Does the pilot advantage survive counterexamples?

**There is no stable accuracy advantage over full input.** Direct + links
won the verbatim comparison twice, tied on source IDs and lost all six
discordant cases on a deliberately difficult metadata panel. Preserve
links when trimming reliable records. When tags or links may be incomplete,
a successful match cannot certify that it is safe to drop the rest.

[Plan frozen at bf23b3e4](protocol.md) · [Questions](objections.mjs) ·
[All new replies](challenge.jsonl) · [Offline tests across V1–V8](sensitivity.md)

## Exact answers

Each cell gives V3 and V4 exact counts followed by their sum. The last
column includes the same two questions twice with padding switched.
Its 16 variants cover 14 distinct source families. Keep the columns
separate. A case count here cannot estimate success on real traffic.

| Model input | Pilot /18 | Repeat /18 | Source IDs /18 | Challenge IDs /16 |
| --- | ---: | ---: | ---: | ---: |
| Full | 4 + 8 = 12 | 5 + 5 = 10 | 5 + 8 = 13 | 8 + 8 = 16 |
| Direct | 1 + 5 = 6 | 1 + 4 = 5 | 1 + 5 = 6 | 3 + 5 = 8 |
| Direct + links | 6 + 8 = 14 | 6 + 7 = 13 | 4 + 9 = 13 | 5 + 5 = 10 |
| Checked Top 2 + links | 5 + 6 = 11 | 6 + 7 = 13 | 4 + 8 = 12 | 3 + 3 = 6 |
| Nearest 2 + links | — | — | — | 5 + 5 = 10 |
| Direct first, keep all | — | — | — | 8 + 8 = 16 |
| Cosine order, keep all | — | — | — | 8 + 8 = 16 |

Dashes indicate controls outside the primary plan. The [separate
follow-up](controls.md) fills in the three remaining ID comparisons.

The pilot called the model independently for each method. Subsequent
runs used one draw per distinct prompt. The score requires the exact
set, including all dependencies. An accurate value in the wrong format
can fail. On V3 stock with IDs, direct + links returned both stock
counts and their date in prose instead of IDs. Full passed. On V4 train
details, full included a stay date instead of the train date. Direct +
links passed. These differences cancel in the ID total.

## Paired results

Read wins and losses from the perspective of **direct + links**.
The last column counts discordant outcomes on identical prompts, which
cannot identify an effect of projection.

| Panel | Compared with | Wins | Losses | Both right | Both wrong | Identical prompts | Discordant among identical |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pilot | Full | 3 | 1 | 11 | 3 | 5 | 0 |
| | Direct | 8 | 0 | 6 | 4 | 7 | 0 |
| | Checked Top 2 | 3 | 0 | 11 | 4 | 16 | 2 |
| Repeat | Full | 3 | 0 | 10 | 5 | 5 | 0 |
| | Direct | 8 | 0 | 5 | 5 | 7 | 0 |
| | Checked Top 2 | 0 | 0 | 13 | 5 | 16 | 0 |
| IDs | Full | 1 | 1 | 12 | 4 | 5 | 0 |
| | Direct | 7 | 0 | 6 | 5 | 7 | 0 |
| | Checked Top 2 | 1 | 0 | 12 | 5 | 16 | 0 |
| Challenge | Full | 0 | 6 | 10 | 0 | 6 | 0 |
| | Direct | 2 | 0 | 8 | 6 | 11 | 0 |
| | Checked Top 2 | 4 | 0 | 6 | 6 | 10 | 0 |
| | Nearest 2 | 4 | 4 | 6 | 2 | 3 | 0 |
| | Direct first | 0 | 6 | 10 | 0 | 6 | 0 |
| | Cosine order | 0 | 6 | 10 | 0 | 2 | 0 |

Removing one entire source family at a time gives a direct + links
margin over full of +1 to +2 on the pilot, +2 to +3 on repeat, −1 to
+1 on IDs and −6 to −5 on the challenge. Related questions share source
records. There is no assumption of independent, identically distributed
draws or statistical significance.

## What changed the result?

- **Projection loss.** Missing links, stale metadata and partial tags
  each hid required evidence on both new tasks. All six direct + links
  failures came from those omissions. In V4 partial, the Tuesday repair
  remained and the prohibition on wiping data disappeared. Answering
  from every surviving record still failed.
- **When similarity helped.** Unchecked nearest neighbors recovered both
  partial cases, the key pickup restriction and current tax status.
  Direct + links recovered both wide cases and the two cases with longer
  current descriptors. The tie at 10 hides four wins in each direction.
- **When ranking hurt.** On the short twins, checked Top 2 selected only
  the two requested facts. Switching irrelevant metadata to the current
  records made it keep only old or declined records. All three full-input
  orders passed both variants. At 16/16 there is no headroom to show an
  ordering benefit over full on this panel.
- **Unanswerable questions.** All four methods got two of three right on
  each original panel. Every method mistook amounts for weights after a
  full handoff. All seven passed the two new unknowns. A no-match fallback
  is insufficient as a general strategy.
- **Cost.** The 143 new requests covered 256 method cells. All completed.
  The CLI reported 1,979,160 input tokens including 1,737,472 cached,
  1,626 output tokens and 839.589 summed seconds. Direct + links used
  994 fewer input tokens than full on repeat and 458 fewer with IDs,
  then 512 more on the challenge. Client overhead and caching vary. No
  reliable cost or latency claim follows.

## Verify offline

The [review](review.mjs) checks the plan against the saved log and
recomputes scores from replies. Missing, duplicate or reassigned trials
and inconsistent verdicts fail verification. Its JSON includes every
comparison, omissions, extra evidence, unknowns, method costs, V3 and V4
breakdowns, and all leave-one-family-out results. In the audit each
shared call appears once per method cell. Use physical totals to count
actual usage. See the [plan](protocol.md) before any new model call.

```sh
node --test ../*.test.mjs *.test.mjs
node review.mjs
node review.mjs audit > all-answers.jsonl
```
