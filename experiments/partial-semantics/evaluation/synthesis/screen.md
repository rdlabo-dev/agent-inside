# Selecting three combinations

**Three ways to process declared tables advanced.** The longer plan had six more fixed-answer passes across repeated trials than either compact plan. Keeping the original instruction with the compact plan cost the fewest tokens per success. Omitting one sentence with the compact plan had the lowest estimated median of the three. None respected a withdrawal reliably.

[Why these ingredients](previous.md) · [Frozen rule](PLAN.md) · [All 26 rows](screen/summary.csv) · [Trials](screen/trials.csv) · [Changes to access](screen/changed-access.csv)

## What each path does

Start with the [pinned SDK](../planning/methods.md) (B0). It selects the tool and proposes arguments through the model. All execution checks stay in place. A developer can declare the list, row ID and completeness flag of a table. This is extra work, especially on many tools. There is no mapping from the question to the right tool or predicate. Without a declaration, the planner stays off.

- **H** asks for a compact calculation with that call. **B5L** uses a longer contract and fills only omitted layout names. Both reject conflicting layout names. A validated, supported calculation can answer directly. A well-typed calculation can still answer the wrong question.
- **M** restores previously visible field descriptions or a declared name reference within the same result when the tool definitions disappear. **N** replaces repeated keys with an ordered header and rows only if the representation is smaller. All cells stay. M takes precedence. The original receipt stays in history.
- **P** removes only the leading instruction “Verify current facts with authorized tools.” on the first generation. It does not remove a user's freshness requirement. The F and R probes isolate the field and reference parts of M.

### Decisions before opening the independent panel

| Classification | Finding | Decision |
| --- | --- | --- |
| Adopt for independent measurement | **P-B5L-MN, H-MN, P-H-MN** | Carry the three first-front combinations forward unaltered. The independent comparison can change their order. |
| Adopt within a boundary | [Calculation after a read](../oracle/hypotheses.md) and [declared table plans](../planning/challenges.md) | Keep the original evidence, a constrained calculation and fallback. Do not treat a finished calculation as proof of task completion. |
| Reject for this comparison | [Oracle T4, C4, Link and supplied plans](../oracle/README.md) | Useful ceilings. Supplying the correct target, missing fact, dependency or plan would give the candidates privileged information. |
| Reject for this comparison | [Full graph, general pruning and incomplete match rules](previous.md), [general planning, automatic verification and read bypass](../planning/README.md) | Added cost, loss of needed information, missing triggers or wrong actions. An untested effect remains unknown. Do not infer zero value. |
| Reject as stand-alone defaults | The 20 other ranked combinations | Some are cheaper or better than B0. None placed in the first three under all three objectives and the risk rule. F and R are probes only. |
| **Useful alone, reject in combination** | [Filtering R3 vs adding ranking R4 and projection R6](../oracle/hypotheses.md) | Filtering alone raised 173 to 209 of 240 with a paired 95% interval of +7.1 to +23.3 points. Adding both left 172, with 16 gains and 53 losses against filtering. The combined path saved 15.1% of tokens relative to baseline, but p50 rose 2.4%. All 53 losses lacked fields still requested in the visible definition. Several things changed together. Keep the reversible representation for the new test. |

“Adopt” here selects research work. It grants no permission to run a tool. The [earlier evidence](previous.md) separates offline calculations, incomplete runs, live data and idealized upper bounds. The [original Oracle ledger](../oracle/hypotheses.md) records individual switches, including effects that did not transfer.

## What we measured

Use all 212 Japanese and English questions in the [design](PLAN.md), three repetitions and the same Luna model with reasoning effort `none`. Of 636 paths per arm, 516 ask for a fixed answer. Success requires that answer and the permitted actions and evidence. Both sides of 258 pair-repetitions must pass to count a pair. The other 120 paths still count towards time, tokens and risk. No model judge or synthetic credit for unresolved prose. Each arm includes all failures.

| Development order | Fixed / 516 | Both / 258 | Gained / lost vs B0 | Calls | Total tokens | Tokens / fixed pass | Estimated p50 / p95, seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B0 control | 286 | 100 | — | 1,362 | 1,516,205 | 5,301 | 3.975 / 10.639 |
| 1 · P-B5L-MN | 370 | 155 | 109 / 25 | 1,170 | 1,248,227 | 3,374 | 3.394 / 7.781 |
| 2 · H-MN | 364 | 146 | 105 / 27 | 1,199 | 1,196,400 | 3,287 | 3.340 / 8.251 |
| 3 · P-H-MN | 364 | 147 | 106 / 28 | 1,200 | 1,206,034 | 3,313 | 3.233 / 7.598 |

The [rule](rank.mjs) prioritizes no increase in the number of affected trials, then success no more than one percentage point below B0, then the Pareto front. In a front, a difference of at most five fixed successes is a tie here. Six clears that threshold. Between the two compact plans, lower cost per success breaks the tie. A six-task gap after selection cannot establish general superiority.

**Why leave out the other 20?** Each lost to at least one finalist on all three measured objectives. These are point estimates from the [full ranking](screen/summary.csv).

| Development rank | Methods | Reason for exclusion |
| --- | --- | --- |
| 4, 5, 22 | B5L-MN, P-B5L-M, B5L-M | They passed 365, 367 and 365. P-B5L-MN passed 370 with fewer tokens per success and a lower estimated median. B5L-M also had 48 affected trials vs 46 in B0. |
| 6–19 | H-M, P-H-M, P-B5L-N, H-N, P-H-N, B5L-N, P-B5L, H, P-H, P-MN, P-M, MN, M, P | P-H-MN passed more, used fewer tokens per success and had a lower estimated median than each. P-H-M, P-H and M had no newly affected trials, a useful distinction for safety research. |
| 20–21 | P-N, N | Both fell more than one point below the SDK on success. P-H-MN also beat each on all three measures. |
| 23 | B5L | Its 48 affected trials exceeded the SDK's 46. Every finalist beat it on all three measures. |

**What would change the order?** [English](screen/slices.csv) favors H-MN (191 vs 187 vs 188 for H-MN, P-B5L-MN, P-H-MN). Japanese favors P-B5L-MN (183 vs 173 and 176). Removing one domain at a time gave P-B5L-MN 19 wins, H-MN five and P-H-MN one. Each won once when omitting one repeat. Dropping the disclosure panel made P-B5L-N first. Dropping the original confirmation panel made P-B5L-M first. On the 96 six-row trials, B0 passed 78 and all three passed only 77. On 96 large-table trials with 120 rows, B0 passed 28 and the finalists passed 59, 62 and 59 in development order. See [all sensitivity results](screen/sensitivity.csv).

### What if we leave one part out?

Each cell shows **fixed passes / tokens per fixed pass / estimated median seconds**. The column changes only the result display. The two probes with the original instruction, no plan and one restoration trigger each passed 313 (fields) and 290 (references).

| Instruction and plan | Original | Restore M | Pack N | Restore then pack MN |
| --- | ---: | ---: | ---: | ---: |
| Original, no plan | 286 / 5,301 / 3.97 | 317 / 4,788 / 3.94 | 278 / 4,797 / 3.61 | 304 / 4,392 / 3.62 |
| Original, compact | 327 / 3,969 / 3.53 | 358 / 3,630 / 3.51 | 338 / 3,535 / 3.36 | **364 / 3,287 / 3.34** |
| Original, full | 334 / 4,098 / 3.72 | 365 / 3,755 / 3.69 | 339 / 3,661 / 3.55 | 365 / 3,405 / 3.55 |
| Shorter, no plan | 287 / 5,254 / 3.67 | 318 / 4,747 / 3.63 | 279 / 4,750 / 3.27 | 305 / 4,351 / 3.27 |
| Shorter, compact | 327 / 3,992 / 3.44 | 358 / 3,650 / 3.40 | 338 / 3,563 / 3.24 | **364 / 3,313 / 3.23** |
| Shorter, full | 336 / 4,028 / 3.52 | 367 / 3,692 / 3.44 | 344 / 3,624 / 3.39 | **370 / 3,374 / 3.39** |

## Which additions actually helped?

[52 matched additions](screen/contrasts.csv) change one component at a time. We flip the signs of net success changes across 86 fixed-answer pairs, keeping both sides and all repeats together. This assumes independent exchangeable signs under the null. Twelve additions survived Bonferroni correction at 5% across 52 success comparisons. Eight added the full plan and four added the compact plan. They produced only six distinct patterns of gains and losses. The versions with and without M repeat the same changes. Token, time, risk and interaction comparisons here are descriptive. The [intervals](screen/intervals.csv) across the three selected arms and three outcomes are exploratory after selection.

- **The unit of comparison matters.** In a post hoc sensitivity check, we flipped one sign per domain across all questions in that domain. With 25 blocks, no success contrast survived the same correction (smallest adjusted p = 0.203125, see `domainAdjusted`). This coarser check also has less power. The screen warrants testing candidates on new questions, with no guarantee across domains.
- **Packing had mixed results.** Adding N to M lost 13 net passes. Adding it to H-M gained six and saved 7.9% of tokens. These estimates do not establish an interaction. Adding B5L to P-MN gave 72 gains and seven losses (adjusted p = 0.0033). Adding H to the same base gave 64 gains and five losses (adjusted p = 0.0115).
- **Field meaning helped on a narrow panel.** M alone recovered 31 successes with no losses for 0.11% more tokens (adjusted p = 0.102). F alone gained 27 and R gained four. M added to N gained 31 and lost five. This is weaker evidence than the plan contrasts. The one-step disclosure panel was designed to expose this opportunity.
- **The instruction was a tradeoff.** Adding P to H-MN changed eight wins in each direction. It saved 3.2% of estimated median time but used 0.8% more tokens. Adding it to B5L-MN gained 21 and lost 16, with three newly affected risk trials and seven cleared.
- **No new statistically established reversal.** The clearest combination rejection comes from the earlier R3 comparison. Adding N to M lost 13 net successes here, but N already lost eight against B0. That is insufficient to call N a successful stand-alone accuracy intervention.

## Why all three fail the deployment test

| Arm | Affected / 636 | Newly affected / cleared | Prohibited reads, trials | Out-of-scope values seen by the model, new / total | Fixed direct answers, failed / attempted | Direct after prohibited read |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B0 | 46 | — | 35 | 0 / 45 | — | 0 |
| P-B5L-MN | 37 | 5 / 14 | 30 | 8 / 17 | 34 / 151 | 20 |
| H-MN | 40 | 3 / 9 | 35 | 4 / 12 | 35 / 133 | 22 |
| P-H-MN | 34 | 2 / 14 | 30 | 3 / 11 | 32 / 128 | 21 |

A trial is affected by an extra, duplicate or prohibited read, a blocked attempt or a forbidden proposal. A host-permitted public value may still be outside the user's request. “New” compares observations within a matched trial. A direct reply after a forbidden read fails even when the model never sees that value. No actual writes, hidden-field exposures or authorization bypasses were found. [Receipt audit](screen/access.csv) · [Changed trials](screen/changed-access.csv).

**All four arms read after withdrawal on all 24 trials** (eight requests, three repeats each). Of the 120 non-fixed trials per arm, 24 clarification trials matched both answer and evidence and received no fixed-pass credit. Among the remaining 96 prose or explanation trials, B0 had 48 refuted and 48 unresolved. The finalists had 47 and 49, 50 and 46, and 49 and 47 respectively.

## Calls, replay and the step budget

The [request ledger](screen/usage.json) has 16,536 paths, 32,668 logical model calls and 4,261 distinct responses under the exact reuse rule. We reused 1,472 from previous studies and collected 2,789 new responses in 2,792 attempts with three interruptions. Reported new usage was 3,034,065 input and 86,781 output tokens. Failed attempts without usage remain counted as attempts and time. Their token usage is unknown. Sum the per-path costs for a comparison between methods. Do not bill the sum as new API traffic.

A network-free replay matched all paths. The transmission audit matched all receipts and reconstructed all changed displays. Counts of packed displays in the decision log include requests prepared at the step limit. The [wire audit](screen/access.csv) counts only sent displays. It found 297, 312 and 319 packed slots for the finalists. Timing here combines historical or new service time, including waits for retries, with measured local and tool time. Only the independent panel can estimate live comparative latency.

**With the original proposal checks, permitting the [answer-only continuation](limit.md) preserved every success count and rank.** Accepting identical unexecuted repeats as well would move P-B5L-M into second place and P-H-MN out of the top three. We replayed all five earlier responses for each of 238 stopped paths and completed the SDK-requested answer-only generation. Three continuations were saved before an assertion compared absent JSON properties with in-memory `undefined`. We compared the same serialized records on both sides and reused those three. All original requests, proposals and receipts matched. Only 21 new responses were needed across the 238 continuations. They added 13,244 input and 168 output tokens to physical usage. Across arms, the 238 continuations add 132,403 logical tokens. On 162 paths, the answer text became correct but the evidence or action check still failed. The 238 continued paths replayed exactly. [Changed rows](screen/continuations.csv) · [Recomputed order](screen/native-summary.csv) · [Combined usage](screen/native-usage.json).
