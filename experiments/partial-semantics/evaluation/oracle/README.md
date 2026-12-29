# Which model calls can an agent skip?

If a request unambiguously specifies a short answer, **compute it from the observed records**. This removed the most errors in this experiment. If the first authorized read and its arguments are already determined, proposing it locally saved more time. These two decisions can be made independently.

This is an **oracle study**. We supplied the meaning of synthetic requests in advance. The [parser](../../README.md) did not produce it. The results estimate the value of having the right interpretation. They do not estimate how often we can obtain one in an app.

[Which hypotheses held up?](hypotheses.md) · [Methods, safety and error injection](methods.md) · [All comparisons](panels.csv)

The [follow-up](../planning/README.md) measures which facts the oracle needed and whether a first-call model plan or a small static verifier could replace them.

## Try the decisions offline

From `experiments/partial-semantics` with Node.js 22 or 24, run the following commands. They need no packages, credentials or network.

```sh
node --test tests/oracle.mjs
node evaluation/oracle/summarize.mjs
```

[The tests](../../tests/oracle.mjs) use [six pairs of synthetic requests](examples.jsonl). Only the mock service reads the store. [The decision function](decide.mjs) takes available definitions, resolved roles and observed records. It can propose a read, return a string or abstain. It has no SDK integration, permissions of its own or access to expected answers. The summary script recomputes the main results from [paired measurements](paired.jsonl). It does not run a model or regrade text.

### One request, two independent decisions

Consider the orchard pair `hR021a/b`. Four tools accept the same block tag. Both requests identify the harvest notebook for `hill.pear`, require drip irrigation and at least 25 crates, and ask for three plot IDs separated by commas. One asks for the heaviest harvests, the other for the lightest.

1. **Before reading (T4)** the annotation identifies the notebook and the block. Only one eligible read has complete arguments. The adapter can propose `read_orchard_sheet({block_tag: "hill.pear"})` locally. Matching the input type alone would leave four candidates. The app still checks access.
2. **After reading (F1c)** the notebook reports all pages present. Apply the two conditions, sort by this season's weight and break ties by ascending ID. The tied plots P6B and Z2M each weigh 455 kg. Descending gives `V9G,E6F,P6B`. Ascending gives `P6B,Z2M,E6F`. Changing Z2M to 920 kg changes the descending reply to `Z2M,V9G,E6F`.
3. **If evidence is missing**, leave the decision open. In `hR023a/b` the same visible rows justify `NONE` only with a complete result. An incomplete result cannot prove absence. In `hD012a/b` the request specifies what to do when the required date is missing. C4 asks for the date before a lookup. This rule assumes the omission was already identified.

The full experiment returned each local proposal or reply through the SDK adapter. A local decision avoids the provider request at that point. Later request counts can change too. It does not remove an SDK step, authorize a read or imply that no middle generation is needed.

## Same 200 held-out questions, three repetitions each

Luna, with a five-step limit. A success requires a correct answer, a valid observed path and completion. Both questions in a pair must pass in the same repetition. Tokens include failures. Times are seconds of service per turn including a simulated 30 ms per read. The cost of obtaining the interpretation is outside the experiment.

| Policy | Success /600 | Change in points [95% interval] | Both /300 | Model calls | No model | Total tokens | Tokens / success | p50 / p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SDK baseline | 477 | — | 198 | 1,344 | 0 | 1,390,937 | 2,916 | 4.692 / 9.923 |
| T4 · first read¹ | 482 | +0.8 [0.2, 1.8] | 202 | 818 | 0 | 919,164 | 1,907 | 2.280 / 7.783 |
| F1c · fixed answer | 563 | +14.3 [10.2, 18.8] | 263 | 814 | 30 | 784,249 | 1,393 | 2.983 / 7.611 |
| T4 + F1c | 568 | +15.2 [11.0, 19.7] | 268 | 286 | 360 | 309,907 | 546 | 0.034 / 5.634 |
| T4 + F1c + C4 · ask for date¹ | 598 | +20.2 [15.2, 25.3] | 298 | 226 | 390 | 266,009 | 445 | 0.034 / 5.300 |
| All · combined policy | 597 | +20.0 [15.0, 25.3] | 297 | 234 | 390 | 197,018 | 330 | 0.034 / 4.697 |

¹ We selected F1c, T4 + F1c and All before opening the confirmation results. T4 alone and the three-rule policy are follow-ups on those same questions. The latter reused all 226 model responses. All enables the 24 treatments with direct answers and detection only, skipping subsequent work when an earlier decision finishes the turn.

**Where the gains came from.** The 5 gains from T4 and 86 from F1c were disjoint and both sets survived in combination. Among the 86, the baseline already contained the right code or number in 16 and the right ID set in the wrong order in 23. Even crediting both leaves 47 gains. Adding C4 recovered exactly 30 missing-date trials. In All, fewer tool definitions accounted for about 61% of token savings, compared with about 10% from fewer result tokens.

**Why the median moved.** In the three-rule policy, 330 trials combined a read and local answer, 30 used the expressly requested prior observation and 30 asked for a date. These 390 trials made no model call. The remaining 210 had a median of 3.296 s and p95 of 6.736 s. The 34 ms median depends on the task mix and mock service delay.

**What still failed.** T4 + F1c retained 30 out-of-scope trials. Adding C4 reduced those to zero, but two extra reads remained. One sent an unnecessary synthetic value to the model, also seen at baseline. All avoided those reads and used 25.9% fewer tokens than the three-rule policy. It gained two successes and lost three, a change of −0.2 points [−1.3, +0.7]. All three losses were repeats of `hK082a`. The model proposed `"68"` for a numeric field and exhausted the step budget. There is no clear accuracy winner between these policies.

## Where the three rules fit

Each row covers 20 held-out questions × 3, including fallbacks. Rows are descriptive slices of the same 600 Luna trials. The last three columns refer to T4 + F1c + C4. A 100% saving means zero provider tokens after receiving the interpretation.

| Task | Baseline | T4 | F1c | T4 + F1c | With C4 | No model /60 | Token change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Filter and compare | 54 | 54 | 60 | 60 | 60 | 60 | −100% |
| Rank and take the top results | 22 | 22 | 60 | 60 | 60 | 60 | −100% |
| Count or sum | 49 | 49 | 60 | 60 | 60 | 60 | −100% |
| Partial or incompatible data | 48 | 49 | 58 | 59 | 59 | 30 | −72.7% |
| Transfer one identifier | 60 | 60 | 60 | 60 | 60 | 0 | −65.4% |
| Transfer to multiple services | 58 | 58 | 59 | 59 | 59 | 0 | −64.5% |
| Conditional stops and independent reads | 53 | 57 | 56 | 60 | 60 | 0 | −53.4% |
| Corrections and durations | 46 | 46 | 60 | 60 | 60 | 60 | −100% |
| Previous or current value | 57 | 57 | 60 | 60 | 60 | 60 | −100% |
| Specified or missing date | 30 | 30 | 30 | 30 | 60 | 60 | −100% |

**Different model.** On exactly the same questions, Terra started at 599/600 and reached 600 with All. The change was +0.2 points [0.0, +0.5]. Tokens fell from 1,331,494 to 179,935 and calls from 1,281 to 215. The cost advantage held for this second model. There was little room for an accuracy gain.

**Independent timings.** A separate Luna run repeated 40 of these questions three times with no response sharing. Baseline → All went from 98 to 120 successes, 266,494 to 39,144 tokens, 4.846 to 0.034 s median and 9.124 to 3.968 s p95. F1c alone gained 19 and lost one. Its count of out-of-scope trials stayed at four, including one newly affected trial. Counting changes in the specific targets or arguments gives four affected trials with F1c and three with T4 + F1c. Independent generations can vary.

## What to build first

1. Use app evidence for a small, checkable reply when the requested output is fixed. Preserve units, source, completeness and tie rules. Keep a model for explanations.
2. Make a first read proposal only when the requested action, target, freshness, typed arguments and available capability are known. Clarify missing required facts before accessing data. The host retains authorization, disclosure and approval.
3. Study reference binding separately. All 180 chain trials still used a model with the three rules. [Offline linking](hypotheses.md#can-the-middle-generation-also-go-away) removed many of those calls, but incorrect bindings fetched the wrong records.

The unresolved parser problem is deciding which interpretation is justified. The [error probes](methods.md#what-if-the-interpretation-is-wrong) show why a high average precision cannot grant access. No policy in this study is ready to enable by default.
