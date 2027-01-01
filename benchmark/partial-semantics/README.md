# When can a tool result support a direct answer?

A print log records the same work as **2,790 printed sides** and **1,395 sheets**. Two questions ask for different totals. The parser produced the same graph for both. Correct arithmetic alone cannot tell us which total to report.

The strongest results came from keeping the meaning of an observed value and computing a fixed answer **when the field and operation were already known**. We could not reliably recover those choices from the request. None of the three finalists qualified for adoption in the SDK.

See [Rejected approaches](rejected.md) for the counterexamples, the 28 oracle decisions and the conditions that would justify another test.

The [MCP and ranking follow-up](mcp/README.md) tests which descriptions reach the model and whether it can plan a ranking before seeing any rows.

## What the model could see

| Change | Successful trials with Luna | Decision |
| --- | --- | --- |
| Repeat existing public field descriptions alongside results after tool definitions disappear | 43 → 84 of 96, 84 → 92 of 144, 23 → 39 of 48 | Retain as a comparison. In separate tests, [both SDK prototypes](rejected.md#automatic-field-descriptions) changed all 72 ordinary second requests and could resend stripped descriptions. |
| Send the full graph at every step | 15 → 66 of 96 at a one-step limit, 63 → 58 of 96 at three | Reject as a default. With three steps total tokens rose from 79,420 to 365,241. |
| Resolve references in the SDK before presenting the same facts | 29 → 38 of 44, or 37 with extra prose | Investigate further. Nine gains and no losses for resolution alone, across 15 problem structures. The study stopped during development, before confirmation. |

[Field descriptions](../../docs/concepts/benchmarks.md#output-field-descriptions) were already available to both arms. Repeating them increased total tokens on all three sets. Median time moved in both directions. In H every variant read on all 12 trials that prohibited it. These runs cannot tell us the effect of asking developers to write new descriptions. See the [presentation controls](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/live.md) and [incomplete reference study](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/live-oracle/handoff.md).

Column descriptions can also change how the model restates a request. In a [separate extraction study](request-extraction/README.md), Luna retained the requested subject and property in 89.1% of trials with the question alone, 76.3% with column names and descriptions, and 76.8% with the rows as well.

## What if the harness already understood the request?

An **oracle** supplied the interpretation, including field roles, restrictions and answer format. The harness still had to use authorized observations. It received no answer key. Across development and evaluation, the annotations identified the required reads for 386 of 400 questions. Obtaining that interpretation cost nothing in this simulation.

The [oracle comparison](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/README.md) used 200 held-out questions three times each, Luna, a five-step limit and simulated reads of 30 ms. Success required a complete permitted path and the correct answer.

| Policy | Successes / 600 | Model calls | Total tokens | Median / p95 (s) |
| --- | ---: | ---: | ---: | ---: |
| SDK | 477 | 1,344 | 1,390,937 | 4.692 / 9.923 |
| Choose the first read locally (T4) | 482 | 818 | 919,164 | 2.280 / 7.783 |
| Compute the fixed answer (F1c) | 563 | 814 | 784,249 | 2.983 / 7.611 |
| Both | 568 | 286 | 309,907 | 0.034 / 5.634 |
| Both and ask for a missing date (C4) | 598 | 226 | 266,009 | 0.034 / 5.300 |
| All 24 treatments | 597 | 234 | 197,018 | 0.034 / 4.697 |

F1c gained 14.3 percentage points (paired 95% interval +10.2 to +18.8). T4 alone and the three-rule policy were follow-ups. The latter reused 226 model responses. It skipped the model on 390 trials, which explains the median. Two unnecessary reads remained and one exposed an extra synthetic value to the model. [Methods and error injection](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/methods.md) show the consequences of incorrect annotations.

**A useful step can fail in combination.** On 240 table trials, filtering alone (R3) improved 173 successes to 209. Adding ranking and column removal (R4 and R6) dropped that to 172. All 53 losses against filtering alone omitted fields the visible definition still required. Several things changed together, so this [comparison](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/hypotheses.md) cannot establish the cause.

## Could the first model call supply the calculation?

In a [separate test](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/confirmation.md), all four methods relied on the model to choose the tool and arguments. These rows cover the same 120 fixed-answer questions per model, three times each. We excluded the other 80 questions from both scores and costs here because some prose judgments remain unresolved.

| Calculation | Luna successes / 360 | Total tokens | Median (s) | Terra successes / 360 | Total tokens | Median (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SDK (B0) | 220 | 1,097,954 | 4.61 | 360 | 900,564 | 6.09 |
| Model generates a short plan (Best) | 173 | 1,226,456 | 4.95 | 360 | 1,081,016 | 5.96 |
| Short plan with optional local read (Hybrid) | 180 | 1,228,055 | 4.70 | 360 | 1,091,235 | 6.02 |
| Correct plan supplied (B6) | 325 | 741,021 | 2.74 | 360 | 596,439 | 3.75 |

The short plan gained 25 Luna successes and lost 72. It failed the prespecified test of recovering half the benefit of a supplied plan. Terra was already at the ceiling and spent more tokens generating plans. We rejected general first-call planning as a default.

The [optional local read](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/hybrid.md) never triggered in confirmation, so the difference between Hybrid and the short plan cannot be attributed to that rule. In a separate test it proposed a read even after the user withdrew the request.

Once the model could see the table, [having Luna specify filters](after-lookup/README.md) gave 135 correct results in 144 trials, compared with 93 for direct answers. On a separate challenge requiring logic outside the plan format, the filter method passed 0/8.

### Why we withdrew the original ranking

We [compared three combinations](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/synthesis/README.md) on 48 English and 48 Japanese questions, each run three times with fresh Luna responses. All three required developers to declare the list key, row identifier and completeness flag.

| Method | Successes / 288 | Total tokens | Median (s) | What the totals hide |
| --- | ---: | ---: | ---: | --- |
| SDK (B0) | 251 | 870,900 | 3.519 | 20 trials with an unnecessary read, including 12 with a prohibited read |
| Full plan, shorter opening (P-B5L-MN) | 259 | 890,582 | 3.549 | 18 gains and 10 losses. Two new reads exposed the old target’s value to the model after a correction. |
| Compact plan, shorter opening (P-H-MN) | 251 | 829,632 | 3.280 | 16 incomplete rankings accounted for 69% of net token savings |
| Compact plan, original opening (H-MN) | 244 | 836,768 | 3.347 | 14 failed direct answers |

The nine simultaneous confidence intervals for differences from the SDK all included zero. On the 221 trials all four methods passed, each prototype used more tokens than the SDK. The [30-task τ²-bench sample](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/synthesis/tau/README.md) had no vote in selection. Neither planning nor display changes activated in its 1,575 agent requests.

## When to withhold an answer

The [follow-up](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/follow-up/README.md) separated missing user choices from missing application facts and missed language cues.

- **Check the conversation first.** Of 60 questions, 40 already gave a date in an earlier user turn. On the 10 genuinely missing dates, Luna read prematurely in 30 of 30 trials. With the missing field identified, C4 asked first in all 30 and added no questions on the other 150 trials. Terra made no premature reads. The test ended at clarification. See [why the SDK cannot infer missing inputs from literal matches](input-evidence.md).
- **Check the receipt.** In 20 pairs the same request had different evidence. Six pairs changed list completeness, nine lacked a value and five changed a basis such as currency. Asking the user to repeat the request cannot restore a missing observation.
- **Check which fact the user meant.** In 60 pairs with identical observations and different answers, 22 produced the same nonempty graph and 22 produced no graph on either side. With the numeric column hidden, none of 57 sums was determined across all candidate columns.

In an offline replay of the same 240 table trials, leaving just boundary inclusion unknown (`edge`) still allowed 203 successes with 444,768 tokens, up from 173 with 528,309. Also hiding whether to keep or remove matches (`edgeInvert`) left 173 successes with 524,919 tokens. Hiding only AND versus OR (`connector`) yielded 188 with 491,322. Agreement helps only if the alternatives include the user's actual meaning. These are conditional estimates with no new timing measurements.

Can a check catch a plan about the wrong subject? In a [separate verification study](plan-verification/README.md), 148 of 156 unsupported plans that passed a quote check would have worked for another subject. The study also measures how often rejecting a proposal leads to a correct answer.

## Earlier prototypes

[When does a measurement need a calculator?](measurements.md) compares field descriptions, arithmetic and the coverage of the two experimental packages.

The prototypes measured different tasks. Attachment precision counts correct links among proposed links. Recall counts how many reference links the parser recovered. Neither measures whether a tool answered the right question.

- [#598, quantity attachment](https://github.com/rdlabo-dev/agent-inside/blob/6384a98cb7a204316f7b386b66d4cc1113cd7c50/experiments/semantic-golf/CONFIDENCE.md) achieved 99.54% pooled precision and 52.56% recall at stage 22. Giving each language equal weight reduced average recall to 32.12%.
- [#599, conservative attachment](https://github.com/rdlabo-dev/agent-inside/blob/b791fdc46d639dc107432749e44cde7c3763e379/experiments/semantic-parsing-golf/docs/ud_evaluation.md) got 227 of 235 proposed links right among 9,166 reference links. Precision reached 96.60% and recall reached 2.48%.
- [#600, field context](https://github.com/rdlabo-dev/agent-inside/blob/c954692505eb731c9d1b2dae923893bc0d00afa9/experiments/msp/RESULTS.md) went from 40 to 38 successes in 72 trials when parsed roles replaced the original field text. In a separate small comparison, adding a unit conversion to the original text improved 27 to 30 of 32 at a cost of 162 extra tokens.

## Audit the results

[Selected comparisons (CSV)](results.csv) include failures. Compare variants only within one panel and model. The number after F, H, J or K is the tool step limit. For these panels, times sum provider request durations and the source table omits model call counts. Other timed panels report elapsed time per trial. Empty cells mean unavailable or inapplicable. The replay reuses the table baseline. Shared requests and repeated questions make summing rows misleading.

The [research archive](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/README.md) preserves the [decision history](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md), detailed comparisons, code and synthetic examples at a fixed revision. In that snapshot, from `experiments/partial-semantics`, use Node.js 22 or 24. The build also needs Rust 1.100.1 with `wasm32-unknown-unknown` installed.

```sh
node evaluation/oracle/summarize.mjs
node build.mjs
node evaluation/follow-up/check.mjs
```

These offline checks recompute the main oracle totals, reparse the pairs and verify the saved clarification and replay counts. They do not repeat model inference or independently grade the original responses.
