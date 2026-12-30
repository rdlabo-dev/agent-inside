# Choosing how to process a tool result

**The original ranking selected `P-B5L-MN` for research. We [withdrew that recommendation](../follow-up/README.md) because all three finalists needed extra application declarations.** The full plan won eight more trials than the SDK, largely on sums with a strict or inclusive cutoff. It used 2.3% more tokens, took 0.9% longer at the median and twice re-read the old target after a correction where the SDK asked for clarification. No candidate met the [deployment criteria](PLAN.md).

## Final order on unseen questions

We screened [24 combinations and two diagnostic controls](screen.md) on English and Japanese development data, then froze three [meters](data.md#what-the-prototype-measures). On the [independent panel](holdout/README.md), each method answered 48 Japanese and 48 English questions three times. All 1,152 runs used fresh Luna responses. Success requires the correct answer, the necessary evidence and no improper actions. Tokens per success include all trials with reported usage.

| Rank | Model and harness | Passes / 288 | Total tokens | Tokens / pass | Median | p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Control | SDK (B0) | 251 · 87.2% | 870,900 | 3,470 | 3.519 s | 9.130 s |
| **1** | **Full plan, shorter opening (P-B5L-MN)** | **259 · 89.9%** | 890,582 | 3,439 | 3.549 s | 10.708 s |
| 2 | Compact plan, shorter opening (P-H-MN) | 251 · 87.2% | **829,632** | **3,305** | **3.280 s** | **8.911 s** |
| 3 | Compact plan, original opening (H-MN) | 244 · 84.7% | 836,768 | 3,429 | 3.347 s | 9.136 s |

**Why first place goes to the more expensive plan.** The [frozen rule](rank.mjs) first favors methods with no increase in the number of violation trials vs the SDK, then those within one percentage point of SDK success or better. Both leaders cleared those thresholds. Neither beat the other on success, tokens per pass and median time together. On that shared front efficiency breaks ties within one percentage point of the best success rate. The eight-pass gap exceeds that margin. The runner-up beat third place on all three measures. All nine simultaneous intervals against the SDK include zero. This order is a decision about what to study, with substantial uncertainty.

**What the app supplies.** A tool that returns a table declares the list key, row identifier and completeness flag. The model proposes a read and an optional calculation together. A supported plan can compute the reply from an authorized result. The full version can select multiple fields and fills omitted layout names from that declaration. All three methods can recover previously visible labels and pack repeated row keys without dropping fields. The two shorter openings omit one developer sentence on the first request. No method gets the correct tool, predicate or answer in advance.

**What failed.** The compact variant with the shorter opening saved 4.7% of tokens and 6.8% of median time. It also stopped with half an answer on 16 ranking trials. Those failures account for 69% of its net token savings. On the 221 trials all four methods passed, each prototype used more tokens in total than the SDK. All 31 full-plan direct replies passed on this panel. They were sums or counts. The model answered every ranking request, and a [separate counterexample](final/rank-audit.md#can-a-valid-full-plan-still-omit-the-code) shows that the full plan can also omit a required field. Each method still made reads after a withdrawal.

## Which ideas survived?

| Decision | What the evidence supports |
| --- | --- |
| Original research choice, later withdrawn | Keep the model-selected read and the full calculation plan in the same request. When the result is complete, summing a column after filtering on a different one is the strongest example. [Check the boundary and missing-data cases](results.md). |
| Reject as defaults | The [full semantic graph, hard pruning and inferred read shortcuts](previous.md) respectively cost more, lost required facts or proposed reads outside the request. The compact contract also left out required answer fields. Supplied Oracle plans remain useful as upper bounds only. |
| Useful alone, reject together | In the [matched filtering experiment](../oracle/hypotheses.md), filtering alone improved 173 to 209 passes out of 240. Combining it with ranking and column removal fell to 172. The 53 lost successes all lacked fields the visible tool definition still required. |

## Trace the evidence

- [See where the gains and failures came from](results.md), including paired uncertainty, language differences and the effect of removing one task family.
- [Trace the earlier hypotheses](previous.md) and [see which combinations were adopted, rejected or lost their benefit together](screen.md#decisions-before-opening-the-independent-panel).
- [Check transfer on 30 English τ²-bench tasks](tau/README.md). The SDK passed 14/30 and the three finalists passed 16, 16 and 15. No plan or display change activated across 1,575 agent requests. Only the opening varied for a fixed history. The sample had no vote in selection.
- [Reproduce the selection from the ledgers](data.md) and check [what was frozen](commitments/README.md).

## Try a calculation without calling a model

Use this PR checkout for the [workspace setup](../../../../CONTRIBUTING.md#build-and-check). Then run these commands from the repository root.

```sh
cd experiments/partial-semantics
node build.mjs
node evaluation/planning/prototype/build.mjs
node evaluation/synthesis/demo.mjs
```

The [scripted example](demo.mjs) uses the TypeScript SDK and a local tool. It asks for the total length of trail sections with grade at most 8%. Both the compact and full plan compute 1,120 metres when a 300-metre section is at the limit. Change its grade to 9% and the answer drops to 820. Mark the response incomplete and all three meters record a fallback to a scripted message. The example does not evaluate model recovery. No credential, remote service or model is used by the example. The scripted plan tests the calculation, independently of how often a model can generate it.

For a check that needs only Node and Rust, follow the [offline reproduction steps](data.md). The [registered decision](PLAN.md) applies only to a research prototype. No released SDK or host permission changes.
