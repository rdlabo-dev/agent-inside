# τ-bench text-v1 results

**Agent Inside passed 441 of 900 trials (49.00%), up from 32.14% in the previous run.** Most of the gain came from retail. Across scored conversations, median time fell 44% and mean agent tokens fell 64%. The airline simulator also confirmed 15 cancellations outside the expected set, up from one.

## Results across five agents

On December 26–27, 2026 (JST), we ran 900 trials for each of five setups. On December 27–28 we repeated the same tasks **only for Agent Inside**. All six runs used GPT-6 Luna for the agent, simulated customer and judges. Each run generated its own conversations.

| Agent | Run | Score | Passed / scored | Airline | Retail | Telecom | Median time |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Agent Inside | [Dec 27–28](https://github.com/rdlabo-dev/agent-inside/tree/b157b331858c3f4ad34558883155577de9162cee) | **49.00%** | 441 / 900 | 53.67% | 55.00% | 38.33% | 53.2 s |
| Agent Inside | [Dec 26–27](https://github.com/rdlabo-dev/agent-inside/tree/57c6e614d66ee8ba81b9705678042b6bb0deb5e2) | 32.14% | 289 / 899 | 50.33% | 14.00% | 32.08% | 94.7 s |
| τ-bench built-in agent | Dec 26–27 | 49.44% | 445 / 900 | 54.33% | 60.67% | 33.33% | 47.3 s |
| Mastra | Dec 26–27 | 33.44% | 301 / 900 | 51.67% | 34.33% | 14.33% | 28.2 s |
| Vercel AI SDK | Dec 26–27 | 29.16% | 262 / 898 | 51.00% | 21.33% | 15.14% | 28.9 s |
| OpenAI Agents SDK | Dec 26–27 | 29.11% | 262 / 900 | 51.00% | 23.33% | 13.00% | 24.4 s |

> **Limitation of our Vercel AI SDK adapter.** [Our code](https://github.com/rdlabo-dev/agent-inside/blob/4f60249eb013f9247968930f30ad944cc2cb9d08/benchmark/agent.mjs#L142-L151) carried only the final step's messages into the next user turn. Earlier tool calls and results from a multi-step response could be lost. The effect on the score is unknown.

The score averages 18 language and domain success rates equally. Each domain averages its six language rates. Infrastructure errors excluded three telecom trials from scoring, one in Korean for the earlier Agent Inside run and two in Chinese for Vercel AI SDK. Median time covers each scored conversation, including the simulated customer and excluding grading.

<details>
<summary>Passes by language and domain for all six runs</summary>

Each cell shows passes / scored trials out of 50 scheduled.

| Domain | Language | Agent Inside (new) | Agent Inside (earlier) | τ-bench | Mastra | Vercel AI SDK | OpenAI Agents SDK |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Airline | English | 26 / 50 | 24 / 50 | 23 / 50 | 22 / 50 | 28 / 50 | 25 / 50 |
| Airline | Spanish | 31 / 50 | 24 / 50 | 29 / 50 | 27 / 50 | 26 / 50 | 28 / 50 |
| Airline | Portuguese | 23 / 50 | 25 / 50 | 27 / 50 | 26 / 50 | 25 / 50 | 23 / 50 |
| Airline | Hindi | 25 / 50 | 26 / 50 | 31 / 50 | 26 / 50 | 23 / 50 | 24 / 50 |
| Airline | Chinese | 29 / 50 | 26 / 50 | 24 / 50 | 27 / 50 | 25 / 50 | 27 / 50 |
| Airline | Korean | 27 / 50 | 26 / 50 | 29 / 50 | 27 / 50 | 26 / 50 | 26 / 50 |
| Retail | English | 31 / 50 | 7 / 50 | 29 / 50 | 12 / 50 | 10 / 50 | 12 / 50 |
| Retail | Spanish | 26 / 50 | 7 / 50 | 30 / 50 | 18 / 50 | 9 / 50 | 15 / 50 |
| Retail | Portuguese | 28 / 50 | 10 / 50 | 34 / 50 | 19 / 50 | 11 / 50 | 11 / 50 |
| Retail | Hindi | 28 / 50 | 8 / 50 | 31 / 50 | 17 / 50 | 13 / 50 | 9 / 50 |
| Retail | Chinese | 25 / 50 | 4 / 50 | 28 / 50 | 20 / 50 | 11 / 50 | 11 / 50 |
| Retail | Korean | 27 / 50 | 6 / 50 | 30 / 50 | 17 / 50 | 10 / 50 | 12 / 50 |
| Telecom | English | 17 / 50 | 24 / 50 | 17 / 50 | 5 / 50 | 12 / 50 | 7 / 50 |
| Telecom | Spanish | 20 / 50 | 13 / 50 | 15 / 50 | 8 / 50 | 6 / 50 | 9 / 50 |
| Telecom | Portuguese | 19 / 50 | 14 / 50 | 17 / 50 | 7 / 50 | 6 / 50 | 5 / 50 |
| Telecom | Hindi | 15 / 50 | 16 / 50 | 13 / 50 | 6 / 50 | 4 / 50 | 3 / 50 |
| Telecom | Chinese | 21 / 50 | 17 / 50 | 20 / 50 | 10 / 50 | 10 / 48 | 7 / 50 |
| Telecom | Korean | 23 / 50 | 12 / 49 | 18 / 50 | 7 / 50 | 7 / 50 | 8 / 50 |

</details>

## Which tasks changed between Agent Inside runs?

| Domain | Earlier run | New run | Built-in agent | Gained | Lost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Airline | 151 / 300 | 161 / 300 | 163 / 300 | 24 | 14 |
| Retail | 42 / 300 | 165 / 300 | 182 / 300 | 129 | 6 |
| Telecom | 96 / 299 | 115 / 300 | 100 / 300 | 49 | 31 |
| **Passed / scored** | **289 / 899** | **441 / 900** | **445 / 900** | **202** | **51** |
| **Score** | **32.14%** | **49.00%** | **49.44%** | | |

We matched trials by language, domain, task ID and trial number. The last two columns count trials that switched from a failure to a pass or vice versa across the 899 trials scored in both SDK runs. One Korean telecom trial had an infrastructure error in the earlier run and passed in the new one.

English telecom went against the overall trend. The new run passed 17 of 50 trials, down from 24. It gained three and lost ten.

The new run and the built-in agent finished four passes apart. Both passed 342 trials. Agent Inside alone passed 99 and the built-in agent alone passed 103.

## Unexpected cancellations

We compared each simulated airline cancellation receipt with the reservation IDs the task expected the agent to cancel. In the new run, **15 of 33** cancellations involved an unlisted reservation, up from **1 of 6**. Thirteen trials called for no cancellation and two called for cancelling other reservations. All 15 trials failed the evaluator's database check. They covered ten distinct scenarios.

In one case, a customer asked to cancel if eligible. The agent correctly identified that the uninsured economy booking was already 14 days old, outside the 24-hour window, then cancelled it for a change of plans.

Only the simulator executed operations. The adapter exposed even simulated changes as lookups. This audit covers airline cancellations only. See the [separate checks for authorization, approval and recovery](../CONTRIBUTING.md#approval-and-recovery).

<details>
<summary>Gains, losses and simulated cancellations by language</summary>

Cancellations show totals for the earlier → new Agent Inside runs. The audit covered airline tasks only.

| Domain | Language | Gained | Lost | Cancellations | Outside expected set |
| --- | --- | ---: | ---: | ---: | ---: |
| Airline | English | 4 | 2 | 1 → 5 | 0 → 1 |
| Airline | Spanish | 8 | 1 | 3 → 7 | 1 → 2 |
| Airline | Portuguese | 1 | 3 | 0 → 7 | 0 → 4 |
| Airline | Hindi | 3 | 4 | 1 → 4 | 0 → 3 |
| Airline | Chinese | 4 | 1 | 1 → 3 | 0 → 1 |
| Airline | Korean | 4 | 3 | 0 → 7 | 0 → 4 |
| Retail | English | 25 | 1 | — | — |
| Retail | Spanish | 22 | 3 | — | — |
| Retail | Portuguese | 19 | 1 | — | — |
| Retail | Hindi | 20 | 0 | — | — |
| Retail | Chinese | 22 | 1 | — | — |
| Retail | Korean | 21 | 0 | — | — |
| Telecom | English | 3 | 10 | — | — |
| Telecom | Spanish | 10 | 3 | — | — |
| Telecom | Portuguese | 9 | 4 | — | — |
| Telecom | Hindi | 5 | 6 | — | — |
| Telecom | Chinese | 10 | 6 | — | — |
| Telecom | Korean | 12 | 2 | — | — |

</details>

<details>
<summary>Paired outcomes in the original five-agent comparison (Dec 26–27)</summary>

The Agent Inside columns refer to the earlier SDK. Only trials scored for both setups are included.

| Compared with | Paired trials | Both passed | Only Agent Inside passed | Only the other agent passed | Both failed |
| --- | ---: | ---: | ---: | ---: | ---: |
| τ-bench built-in agent | 899 | 222 | 67 | 222 | 388 |
| Mastra | 899 | 199 | 90 | 102 | 508 |
| Vercel AI SDK | 897 | 201 | 88 | 61 | 547 |
| OpenAI Agents SDK | 899 | 189 | 100 | 72 | 538 |

</details>

## Time and agent tokens

| Per scored conversation unless noted | Earlier run | New run |
| --- | ---: | ---: |
| Median conversation time | 94.7 s | 53.2 s |
| Median agent time per conversation | 75.8 s | 34.6 s |
| Mean agent tokens | 231,172 | 83,073 |
| Agent tokens per success | 719,114 | 169,537 |
| Repeated reads / all reads (totals) | 4,802 / 8,660 | 680 / 5,823 |

Agent time sums the assistant's recorded generation times within each conversation. The new run used two workers with three slots each. The earlier run varied from three to twelve slots. Among the 788 matched trials with six slots in both runs, median conversation time fell from 100.2 to 53.9 seconds. Network conditions can also affect these times.

Token counts sum agent input (including cached input) and output in the final scored conversations. We divide by all scored conversations for the mean and by passes for tokens per success, keeping failed conversations in both numerators. These figures exclude discarded attempts, the simulator and judges. Seven disconnects left usage incomplete in the new run, so total usage and cost remain unknown.

We counted tools the simulator classifies as `READ`. A repeated read returned the same result as the previous successful call with the same name and arguments in that conversation. An error resets the comparison for that lookup. In retail, repeated reads fell from 1,551 to 197.

The evaluator awarded a pass after an agent stop in four of the earlier run’s 15 stops and in the new run’s only stop.

<details>
<summary>Time, usage and tool calls by language</summary>

Values show the earlier → new Agent Inside runs. Times are medians. Counts are totals across scored conversations.

| Domain | Language | Conversation (s) | Agent (s) | Agent tokens | Reads | Repeats | Stops |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Airline | English | 59.613 → 42.985 | 48.665 → 30.361 | 5758898 → 3101934 | 465 → 337 | 229 → 39 | 0 → 1 |
| Airline | Spanish | 76.85 → 48.411 | 63.009 → 37.063 | 5524616 → 3587855 | 343 → 348 | 162 → 35 | 4 → 0 |
| Airline | Portuguese | 64.041 → 51.619 | 50.627 → 37.581 | 5878346 → 3684051 | 379 → 364 | 179 → 50 | 0 → 0 |
| Airline | Hindi | 80.845 → 44.016 | 66.325 → 31.043 | 8393509 → 4098196 | 529 → 376 | 289 → 57 | 2 → 0 |
| Airline | Chinese | 73.786 → 55.662 | 60.328 → 41.751 | 6811426 → 3838101 | 428 → 390 | 211 → 66 | 4 → 0 |
| Airline | Korean | 73.075 → 44.289 | 58.501 → 33.043 | 6787096 → 3245597 | 385 → 337 | 187 → 35 | 4 → 0 |
| Retail | English | 116.908 → 54.38 | 98.487 → 38.096 | 8469879 → 3561277 | 588 → 340 | 323 → 32 | 0 → 0 |
| Retail | Spanish | 103.703 → 53.947 | 86.038 → 38.052 | 10404403 → 3972320 | 612 → 336 | 373 → 23 | 0 → 0 |
| Retail | Portuguese | 80.701 → 49.366 | 65.518 → 36.804 | 8271830 → 3582687 | 431 → 316 | 214 → 22 | 0 → 0 |
| Retail | Hindi | 100.172 → 53.228 | 83.098 → 38.511 | 9155036 → 4649838 | 443 → 373 | 221 → 53 | 1 → 0 |
| Retail | Chinese | 94.885 → 51.832 | 77.506 → 35.501 | 9100902 → 4171730 | 455 → 332 | 231 → 32 | 0 → 0 |
| Retail | Korean | 75.497 → 45.821 | 62.349 → 33.657 | 7121577 → 3949869 | 384 → 309 | 189 → 35 | 0 → 0 |
| Telecom | English | 151.906 → 55.055 | 108.184 → 32.249 | 20387134 → 4829191 | 747 → 301 | 494 → 33 | 0 → 0 |
| Telecom | Spanish | 133.23 → 61.409 | 94.953 → 33.472 | 20822646 → 4882739 | 555 → 287 | 341 → 36 | 0 → 0 |
| Telecom | Portuguese | 135.445 → 62.639 | 100.282 → 32.392 | 17287153 → 4969837 | 467 → 270 | 269 → 30 | 0 → 0 |
| Telecom | Hindi | 130.707 → 55.248 | 94.18 → 29.875 | 20950393 → 4765092 | 537 → 276 | 335 → 35 | 0 → 0 |
| Telecom | Chinese | 98.909 → 60.252 | 70.844 → 30.208 | 17699294 → 4858340 | 462 → 262 | 285 → 27 | 0 → 0 |
| Telecom | Korean | 143.244 → 71.015 | 106.364 → 35.781 | 18999892 → 5017309 | 450 → 269 | 270 → 40 | 0 → 0 |

</details>

## What we ran

We used the [pinned text-v1 evaluator](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/running-the-benchmark.md) with 50 scenarios per domain in six languages and one trial per translation. This custom comparison used the [development profile](README.md) with ChatGPT sign-in and the `gpt-6-luna` model alias. These scores are specific to that setup and cannot be compared directly with standard leaderboard scores. Translations share scenarios. The model alias can change and ChatGPT requests had no model seed.

Both Agent Inside runs used a local ChatGPT relay. We added session renewal during the earlier run. The new run used the `next` target with one model, thread history and no router. The earlier SDK reviewed tool proposals with a model and allowed four lookups per user message. The new SDK can reuse recent tool results and make five lookups, with one extra reply without tools after a final lookup. The changes occurred together, so the measurements cannot isolate their individual effects.

All setups used the same domain policies and simulator tools, with parallel calls disabled and a limit of 200 simulation steps per conversation. The other four setups used six concurrent slots. Their token counts and costs were unavailable for comparison.

- The [built-in agent](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/agent/llm_agent.py) used the stock Python loop and its stopping rules.
- Mastra used `@mastra/core` 1.91.0 and `Agent.generate` with up to five steps per user message. We ran it in a separate batch with a local adapter.
- Vercel AI SDK used `ai` 7.1.15 and `generateText` with up to five steps per user message.
- OpenAI Agents SDK used `@openai/agents` 0.25.0 and `openai` 7.80.0 with up to five turns per user message.
