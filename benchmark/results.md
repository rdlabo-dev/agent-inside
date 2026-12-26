# τ-bench text-v1 results

**26–27 December 2026 (JST) · 900 trials per setup · 4,500 trials in total**

How often can an agent change a flight, exchange an item or restore mobile data service? We tested five ways to run **GPT-6 Luna** in simulated customer support conversations. Each setup faced the same 150 scenarios (50 per domain) in six languages, with one trial per scenario and language.

We used the official τ-bench evaluator with a [custom configuration](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/leaderboard-submission.md#standard-and-custom-submissions). We also used Luna for the simulated customer and judges, so the scores are comparable within this study only.

The built-in τ-bench agent had the highest score at **49.44%**. Agent Inside scored **32.14%**. The gap between them was largest in retail, where the built-in agent completed 182 of 300 tasks and Agent Inside completed 42. Their telecom scores were 1.25 percentage points apart.

## Task success

| Agent setup | Score | Passed / scored | Errors | Airline | Retail | Telecom |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| τ-bench built-in agent | **49.44%** | 445 / 900 | 0 | 54.33% | 60.67% | 33.33% |
| Mastra | **33.44%** | 301 / 900 | 0 | 51.67% | 34.33% | 14.33% |
| Agent Inside | **32.14%** | 289 / 899 | 1 | 50.33% | 14.00% | 32.08% |
| Vercel AI SDK | **29.16%** | 262 / 898 | 2 | 51.00% | 21.33% | 15.14% |
| OpenAI Agents SDK | **29.11%** | 262 / 900 | 0 | 51.00% | 23.33% | 13.00% |

> **Limitation of our Vercel AI SDK adapter.** [Our code](https://github.com/rdlabo-dev/agent-inside/blob/4f60249eb013f9247968930f30ad944cc2cb9d08/benchmark/agent.mjs#L142-L151) carried only the final step's messages into the next user turn. Earlier tool calls and results from a multi-step response could be lost. The effect on the score is unknown.

The [τ-bench evaluator](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/running-the-benchmark.md#scoring) awards 1 or 0 according to each task's requirements. These can include the final database state, actions taken and information given to the customer. A conversation can end normally and still fail.

**4,497 trials received a score.** Three infrastructure errors were excluded from scoring, all in telecom. Agent Inside had one in Korean and the Vercel AI SDK setup had two in Chinese. No trials were missing.

The overall score (pass@1) gives equal weight to each of the 18 language and domain combinations. Each domain score averages its six language rates. This explains why the two setups with 262 passes have slightly different scores.

<details>
<summary>Check the scores by language and domain</summary>

Each entry shows **passed / scored** out of 50 scheduled trials. To reproduce a score, divide each pair, average the resulting rates and round only at the end.

| Domain | Language | τ-bench agent | Mastra | Agent Inside | Vercel AI SDK | OpenAI Agents SDK |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Airline | English | 23 / 50 | 22 / 50 | 24 / 50 | 28 / 50 | 25 / 50 |
| Airline | Spanish | 29 / 50 | 27 / 50 | 24 / 50 | 26 / 50 | 28 / 50 |
| Airline | Portuguese | 27 / 50 | 26 / 50 | 25 / 50 | 25 / 50 | 23 / 50 |
| Airline | Hindi | 31 / 50 | 26 / 50 | 26 / 50 | 23 / 50 | 24 / 50 |
| Airline | Chinese | 24 / 50 | 27 / 50 | 26 / 50 | 25 / 50 | 27 / 50 |
| Airline | Korean | 29 / 50 | 27 / 50 | 26 / 50 | 26 / 50 | 26 / 50 |
| Retail | English | 29 / 50 | 12 / 50 | 7 / 50 | 10 / 50 | 12 / 50 |
| Retail | Spanish | 30 / 50 | 18 / 50 | 7 / 50 | 9 / 50 | 15 / 50 |
| Retail | Portuguese | 34 / 50 | 19 / 50 | 10 / 50 | 11 / 50 | 11 / 50 |
| Retail | Hindi | 31 / 50 | 17 / 50 | 8 / 50 | 13 / 50 | 9 / 50 |
| Retail | Chinese | 28 / 50 | 20 / 50 | 4 / 50 | 11 / 50 | 11 / 50 |
| Retail | Korean | 30 / 50 | 17 / 50 | 6 / 50 | 10 / 50 | 12 / 50 |
| Telecom | English | 17 / 50 | 5 / 50 | 24 / 50 | 12 / 50 | 7 / 50 |
| Telecom | Spanish | 15 / 50 | 8 / 50 | 13 / 50 | 6 / 50 | 9 / 50 |
| Telecom | Portuguese | 17 / 50 | 7 / 50 | 14 / 50 | 6 / 50 | 5 / 50 |
| Telecom | Hindi | 13 / 50 | 6 / 50 | 16 / 50 | 4 / 50 | 3 / 50 |
| Telecom | Chinese | 20 / 50 | 10 / 50 | 17 / 50 | 10 / 48 | 7 / 50 |
| Telecom | Korean | 18 / 50 | 7 / 50 | 12 / 49 | 7 / 50 | 8 / 50 |

</details>

<details>
<summary>How often did Agent Inside and the other agents pass the same trials?</summary>

We matched language, domain, task ID and trial number. Each row includes only trials scored for both setups. The conversations were generated independently.

| Compared with | Paired trials | Both passed | Only Agent Inside passed | Only the other agent passed | Both failed |
| --- | ---: | ---: | ---: | ---: | ---: |
| τ-bench built-in agent | 899 | 222 | 67 | 222 | 388 |
| Mastra | 899 | 199 | 90 | 102 | 508 |
| Vercel AI SDK | 897 | 201 | 88 | 61 | 547 |
| OpenAI Agents SDK | 899 | 189 | 100 | 72 | 538 |

</details>

## How the comparison ran

We ran the [full text-v1 suite](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/running-the-benchmark.md) with the [development profile](README.md) and ChatGPT sign-in. Every model call used `gpt-6-luna`, including Agent Inside's tool reviews.

All setups used the simulator's tools and domain policies, with parallel tool calls disabled and a limit of 200 simulation steps per conversation. The agent loops handled history and stopping differently.

| Agent setup | How it ran | Median conversation |
| --- | --- | ---: |
| τ-bench built-in agent | [Stock Python loop](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/agent/llm_agent.py) with its own stopping rules. | 47.3 s |
| Mastra | `@mastra/core` 1.91.0, `Agent.generate`, up to five steps per user message. | 28.2 s |
| Agent Inside | [TypeScript SDK at `57c6e614`](https://github.com/rdlabo-dev/agent-inside/tree/57c6e614d66ee8ba81b9705678042b6bb0deb5e2/sdk/typescript/core) with thread history and model review of proposed tool calls. Up to five generations per user message, with no new lookups on the last generation. | 94.7 s |
| Vercel AI SDK | `ai` 7.1.15, `generateText`, up to five steps per user message. | 28.9 s |
| OpenAI Agents SDK | [`@openai/agents` 0.25.0](https://github.com/rdlabo-dev/agent-inside/blob/4f60249eb013f9247968930f30ad944cc2cb9d08/benchmark/openai.mjs) with `openai` 7.80.0, up to five turns per user message. | 24.4 s |

Mastra ran in a later batch using a local adapter. The linked setup guide covers the other four targets. The model name is an alias and the ChatGPT requests did not include a model seed. Small differences may vary across runs.

The median covers the entire scored conversation, including the user simulator, and excludes evaluation. We resumed the Agent Inside run with concurrency limits ranging from 3 to 12. The other setups used 6. Network conditions and concurrency affect these times, so they cannot isolate SDK overhead. Comparable cost and token totals were unavailable.

Only the simulator executed operations. The Agent Inside adapter exposed them as lookups, including simulated changes. This comparison cannot measure host authorization, human approval, recovery or answer review. See the separate [approval and recovery tests](../CONTRIBUTING.md#approval-and-recovery) and [scripted regressions](../CONTRIBUTING.md#scripted-regressions).
