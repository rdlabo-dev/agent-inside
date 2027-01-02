# Should large requests keep typed output hints?

**Keep A as the default.** C is worth testing in applications that repeatedly lose useful reads. On deliberately oversized catalogs C improved Luna success by 25 percentage points, but each success consumed 2.62 times as many tokens as today's omission path. No additional request became admissible. Ordinary usage incidence remains unknown.

| Luna under size pressure | A current | B before output omission | C before previous reads |
|---|---:|---:|---:|
| First requests with output hints | 0/36 | 36/36 | 36/36 |
| Rescues among A omissions | reference | 36/36 | 36/36 |
| First requests retaining previous reads | 0/8 | 0/8 | 8/8 |
| Local size stops | 0 | 0 | 0 |
| First required name or correct abstention | 14/36 | 24/36 | 30/36 |
| First usable in order | 8/36 | 21/36 | 27/36 |
| Success | 19/36 | 28/36 | 28/36 |
| Mean initial input | 1,660 | 6,556 | 6,564 |
| Mean total | 3,762 | 15,610 | 14,509 |
| Total tokens per success | 7,128 | 20,070 | 18,654 |
| Repeated proposals per task | 0 | 0.03 | 0.03 |
| Mean seconds / p95 | 7.04 / 14.86 | 7.64 / 12.56 | 6.94 / 12.56 |
| Normal local median ms | 0.843 | 0.818 | 0.839 |
| Oversize local median ms | 2.384 | 6.097 | 5.988 |
| Added Wasm bytes / gzip | 0 | 6,666 / 2,494 | 6,666 / 2,494 |

These are **conditional** results. The same 18 questions were run twice using 52 or 53 tools with no padding. Each block lacked hints in A and recovered them in B and C. All tools kept a hint on rescue. The path notation loses explicit closed-object constraints. This is partial information recovery. With no earlier thread B and C share 28 identical runs. The denominator is 80 physical Luna trials, plus 20 Terra trials and a separate seven-trial pilot. No pooling with prior studies. Timing and build figures use the hardened prototype. [Methods and replication](methods.md) · [Plan](protocol.md) · [Trials](results/trials.csv) · [Requests](results/requests.csv) · [Summaries](results/summary.csv)

## How common is the problem?

[Archived request sizes](results/baseline-frequency.csv) cover 3,400 first requests among 7,631 calls in the original experiment and all 6,904 calls in its follow-up. None of the 10,304 observed bodies exceeded 32 KiB and four exceeded 16 KiB. These are reserialized outgoing bodies after selection and study transformations. They cannot establish the original admission size, preflight stop count or omission rate. The earlier [720 trials](../../tool-descriptions/trials.csv) report 3,252 steps without request bodies. A separate local historical tau agent log had 37,667 usage records without bodies or omission flags. The NestJS stock sample measured 1,486 bytes under the local gate.

There is a real exception. The [previous tau pilot](../followup/results/tau-usage.csv) recorded zero available hints on **5/30 tool-bearing Current calls** before study substitution. Each lacked all 16 expected hints. Five of 35 None and three of 33 U2 calls also lacked hints before substitution. Tool-free calls are excluded here. The log cannot quantify earlier read or answer omissions. The archived tau definitions have success/error unions, which this conservative converter skips. The observed omissions therefore offer no direct evidence of recoverable traffic.

## What changed under pressure?

- In the [synthetic grid](results/rescue-rates.csv), 22/84 requests lost hints in A. Both candidates recovered 7/22 (31.8%). All seven kept all paths but lost closure annotations. Neither regressed admission. All 62 ordinary grid bodies were identical. In 26 padded boundary tests ten stopped in every arm. One of 16 admitted requests lost output hints and both candidates rescued it. C also preserved the prior read on the one admitted request where A lost it. Zero rescues of ten size stops. No unnecessary compression.
- On the [paired Luna comparisons](results/paired-comparisons.csv), both alternatives gained 11 and lost two successes. The 95% interval for the 25-point gain was 5.56 to 44.44 by question and 5.56 to 47.22 by template. Selection alone went from 7 to 12 successes out of 16, handoffs from 4 to 8 out of 12. Without prior reads, first required selection rose from 14/28 to 24/28. A premature call to a required downstream service still counts there. Order-aware accuracy rose from 8/28 to 21/28. [Reversals](results/failure-analysis.csv) include a new invalid delivery ID and a missed branch lookup. Within-arm success changed across repetitions on 5/18 A and 2/18 B and C questions.
- For previous reads all three passed 8/8. C reduced rechecks from eight to two and saved 4,956 tokens per task versus B on this subset. The requery difference was −0.75 per task [−1, −0.5] on only two templates. C still cost 11,662 versus A's 4,343 tokens. Zero observed success difference cannot establish equivalence.
- Terra passed 8/9 in A and 9/9 in both alternatives. The difference of 11.11 points [0, 33.33] is inconclusive. Results use model aliases. The live transport covered TypeScript only.
- B and C increased first input by 4,895 and 4,904 tokens respectively. C increased cumulative usage by 10,746 [8,795, 13,139] per exposed task. Even excluding every cached token, C consumed 471,240 uncached input plus output tokens across 36 blocks versus 125,969 for A. No plan price was available. Neither retry nor cache savings offset the increase. The one repeated proposal failed. A single observable type mismatch occurred on the shared B/C path. No argument shape mismatch was detected. The traces cannot explain all wrong choices.

## How often would it pay?

The [scenario table](results/frequency-scenarios.csv) assumes the specified share of **tasks** has the same mix and rescue opportunity as this targeted study. It is optimistic when the cause is large inputs or unsupported unions. At 0.1% exposure C adds an expected 2.5 successes and 107,464 tokens per 10,000 tasks. At 1% it adds 25 successes and about 1.07 million tokens. No request-to-task conversion is assumed. Every installation carries the extra code. A and C offer the clearest tradeoff between small distribution and conditional quality. B offered no observed success advantage over C and required more rechecks.

[Selective compression](results/compression.csv) could change just 39 of 1,412 tool definitions across 27 constructed catalogs instead of 1,400. One or two per request suffice. With fixed escaping and additive independent savings, sorting by descending bytes minimizes the count. O2 and O3 coincide. Prioritizing fewer lost closures also changed 39 and dropped 39 closure flags versus 1,433 for O1. Selection costs a sort and per-tool byte accounting. It preserves more full schemas near the limit, leaving less space for later results. Accuracy under that selective policy is untested. Defer it.

## Hypothesis decisions

| Hypothesis | Decision | Evidence or gap |
|---|---|---|
| H1 hint rescue | Supported | 7/22 synthetic omissions and 27/27 constructed catalogs, with closure loss |
| H2 first choice | Supported under pressure | B gained 27.78 points [11.11, 47.22] across Luna blocks |
| H3 task success | Supported under pressure | 11 wins and two losses, small clustered sample |
| H4 cost recovered by fewer retries | Rejected here | Both alternatives exceeded 18,000 tokens per success |
| H5 preserve reads and avoid rechecks | Supported on the two templates | C retained eight reads, six fewer rechecks |
| H6 ordinary behavior and overhead | Supported for measured paths | Matching requests, no extra prepare or conversion, timing differences within 0.025 ms. No proof of zero overhead |
| H7 rare enough to outweigh benefits | Unresolved | No representative preflight incidence or value per success |
| H8 constraint loss hurts decisions | Unresolved | Enum and bounds retained in full, closure effects not isolated |
| H9 cache disruption dominates | Unresolved | No live switches in this sample. Cached usage alone cannot identify the counterfactual |

Before a default change, measure anonymized preflight counters in representative apps with approval, separate recoverable omissions from unsupported catalogs, and test heterogeneous tools and histories. No telemetry or customer changes are included here.
