# τ-bench text-v1 results

**Agent Inside passed 441 of 900 trials (49.00%), up from 32.14% in the previous run.** Most of the gain came from retail. Across scored conversations, median time fell 44% and mean agent tokens fell 64%. The airline simulator also confirmed 15 cancellations outside the expected set, up from one.

We tested [Agent Inside at `b157b331`](https://github.com/rdlabo-dev/agent-inside/tree/b157b331858c3f4ad34558883155577de9162cee) on December 27–28, 2026 (JST). We reused the [December 26–27 results](https://github.com/rdlabo-dev/agent-inside/blob/5128ae1736bc2a87fc39702e5d959eda7ea564fe/benchmark/results.md) for the [earlier SDK](https://github.com/rdlabo-dev/agent-inside/tree/57c6e614d66ee8ba81b9705678042b6bb0deb5e2) and the built-in τ-bench agent. Only Agent Inside ran again.

## Which tasks changed?

| Domain | Earlier SDK | New run | Built-in agent | Gained | Lost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Airline | 151 / 300 | 161 / 300 | 163 / 300 | 24 | 14 |
| Retail | 42 / 300 | 165 / 300 | 182 / 300 | 129 | 6 |
| Telecom | 96 / 299 | 115 / 300 | 100 / 300 | 49 | 31 |
| **Passed / scored** | **289 / 899** | **441 / 900** | **445 / 900** | **202** | **51** |
| **Score** | **32.14%** | **49.00%** | **49.44%** | | |

The score averages the 18 language and domain success rates equally. We matched trials by language, domain, task ID and trial number. The last two columns count trials that switched from a failure to a pass or vice versa across the 899 trials scored in both SDK runs. One Korean telecom trial had an infrastructure error in the earlier run and passed in the new one.

English telecom went against the overall trend. The new run passed 17 of 50 trials, down from 24. It gained three and lost ten.

The new run and the built-in agent finished four passes apart. Both passed 342 trials. Agent Inside alone passed 99 and the built-in agent alone passed 103. Each run generated its own conversations.

## Unexpected cancellations

We compared each simulated airline cancellation receipt with the reservation IDs the task expected the agent to cancel. In the new run, **15 of 33** cancellations involved an unlisted reservation, up from **1 of 6**. Thirteen trials called for no cancellation and two called for cancelling other reservations. All 15 trials failed the evaluator's database check. They covered ten distinct scenarios.

In one case, a customer asked to cancel if eligible. The agent correctly identified that the uninsured economy booking was already 14 days old, outside the 24-hour window, then cancelled it for a change of plans.

Only the simulator executed operations. The adapter exposed even simulated changes as lookups. This audit covers airline cancellations only. See the [separate checks for authorization, approval and recovery](../CONTRIBUTING.md#approval-and-recovery).

## Time and agent tokens

| Per scored conversation unless noted | Earlier SDK | New run |
| --- | ---: | ---: |
| Median conversation time | 94.7 s | 53.2 s |
| Median agent time per conversation | 75.8 s | 34.6 s |
| Mean agent tokens | 231,172 | 83,073 |
| Agent tokens per success | 719,114 | 169,537 |
| Repeated reads / all reads (totals) | 4,802 / 8,660 | 680 / 5,823 |

Conversation time includes the simulated customer and excludes grading. Agent time sums the assistant's recorded generation times within each conversation. The new run used two workers with three slots each. The earlier run varied from three to twelve slots. Among the 788 matched trials with six slots in both runs, median conversation time fell from 100.2 to 53.9 seconds. Network conditions can also affect these times.

Token counts sum agent input (including cached input) and output in the final scored conversations. We divide by all scored conversations for the mean and by passes for tokens per success, keeping failed conversations in both numerators. These figures exclude discarded attempts, the simulator and judges. Seven disconnects left usage incomplete in the new run, so total usage and cost remain unknown.

We counted tools the simulator classifies as `READ`. A repeated read returned the same result as the previous successful call with the same name and arguments in that conversation. An error resets the comparison for that lookup. In retail, repeated reads fell from 1,551 to 197.

## What we ran

We used the [pinned text-v1 evaluator](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/running-the-benchmark.md) with 50 scenarios per domain in six languages and one trial per translation. This custom comparison used the [development profile](README.md) with ChatGPT sign-in and `gpt-6-luna` for the agent, customer and judges. These scores are specific to that setup and cannot be compared directly with standard leaderboard scores. Translations share scenarios. The model alias can change and ChatGPT requests had no model seed.

Both SDK runs used a local ChatGPT relay. We added session renewal during the earlier run. The new run used the `next` target with one model, thread history and no router. The earlier SDK reviewed tool proposals with a model and allowed four lookups per user message. The new SDK can reuse recent tool results and make five lookups, with one extra reply without tools after a final lookup. The changes occurred together, so the measurements cannot isolate their individual effects.

The [aggregate CSV](results.csv) gives one row per language and domain. The prefixes `old`, `new` and `stock` refer to the earlier SDK, the new run and the built-in agent. Token, read, agent stop and cancellation counts are totals for scored trials in that row. The evaluator can award a pass after an agent stop. This happened in four of the earlier run’s 15 stops and in the new run’s only stop.
