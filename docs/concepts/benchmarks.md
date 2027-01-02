# Benchmarks

The assistant gives the correct stock count for red. How many times did it query the inventory service?

## Scripted scenarios

The [Promptfoo regression tests](../../CONTRIBUTING.md#scripted-regressions) check the answer and the sequence of lookups independently.

| Scenario | Expected calls |
| --- | --- |
| The user specifies red | Look up red once |
| The user omits the color | Wait for the user to specify a color before looking up stock |
| The model proposes an unsupported color, then red | Reject the invalid input and look up red once |

The scripts supply fixed responses and token counts. They test schema validation and retries. Both red and blue are valid inputs, so validation alone cannot detect a request for blue when the user asked for red. These scripts cannot tell you how often a model makes that mistake.

## Tool descriptions

What does a version code like `B` mean? In [720 attempts across 60 questions](../../benchmark/tool-descriptions/README.md), showing field names with descriptions used 42.6% fewer tokens than showing the full output schema. The model succeeded on 145 of 180 attempts with names and descriptions and 141 with the full schema. The difference in success rates was inconclusive.

Adding descriptions to names alone yielded nine more successes overall. Eight came from six questions that required interpreting version codes. See the [measurements by format](../../benchmark/tool-descriptions/output.csv) and the [earlier placement and encoding experiments](../../benchmark/tool-descriptions/december-2026.md).

### Output field descriptions

The final request can omit tool definitions once the agent reaches its tool step limit. The SDK does not copy field descriptions into results automatically. Can the model answer more accurately if it still sees what each value measures?

In [three comparisons](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/live.md#same-limit-same-initial-instructions), both versions started with the same field descriptions. The tool step limit was one for H and J and two for K. Each arrow compares the original results (`raw`) with a version that repeated the descriptions alongside the values in the final request (`envelope`).

We ran each synthetic task three times with `gpt-6-luna` and the TypeScript SDK. The [measurements](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/live.csv) include failed attempts.

| Task set | Matching answers | Successful tasks | Total tokens | Median model time (ms) |
| --- | ---: | ---: | ---: | ---: |
| 32 questions (H) | 46 → 84 of 96 | 43 → 84 of 96 | 83,791 → 89,241 | 3,239 → 3,216.5 |
| 48 questions (J) | 105 → 113 of 144 | 84 → 92 of 144 | 106,237 → 109,846 | 3,178.5 → 3,202 |
| 16 conversations (K) | 24 → 41 of 48 | 23 → 39 of 48 | 41,389 → 42,325 | 4,156.5 → 3,933 |

Task success required both a correct answer and the expected tool use. Repeating descriptions raised task success by 5.6 to 42.7 percentage points and increased total tokens by 2.3% to 6.5%. Tokens per success fell. Response times varied.

All gains in J came from three questions. These tests measured the effect of repeating existing descriptions. They did not isolate the effect of writing a description in the first place.

See how to describe a price in [TypeScript](../typescript/tools.md#describe-ambiguous-output-fields) or [Python](../python/tools.md#describe-ambiguous-output-fields).

## Computing an answer from tool results

A print log records 2,790 printed sides and 1,395 sheets. Which number answers the question? The [partial semantics study](../../benchmark/partial-semantics/README.md) compares preserving field meanings, asking the model to choose a calculation and supplying the correct calculation in advance. It also shows when the evidence is insufficient to answer.

## τ-bench text-v1

For live measurements, a custom runner gives the same tasks to the Vercel AI SDK, the default τ-bench agent, and Agent Inside. The official evaluator scores the results. The optional `router-agent` target measures classification overhead with the same model at all three tiers.

### Read the results

The [December 2026 report](../../benchmark/results.md) compares two Agent Inside revisions with the built-in τ-bench agent, Mastra, Vercel AI SDK and OpenAI Agents SDK on the same 900 tasks.

At the time, our Vercel AI SDK adapter carried only the final step into the next turn. It now keeps all steps, including earlier tool results. The effect on the score is unknown.

Compare successes and regressions on the same tasks in `comparison.json`. Consider token usage, elapsed time, and estimated agent cost alongside task completion. Treat missing measurements as unknown. Simulator and judge model costs are calculated separately.

### Reproduce a run

[Set up the pinned environment](../../benchmark/README.md), then run `npm run benchmark` to inspect the agents, models, and number of tasks. Only a [live comparison](../../benchmark/README.md#paid-comparison) incurs model charges. Compare results within the same profile and keep the versions and trial logs.

### Limitations

Only the simulator performs operations. The adapter exposes every operation as a lookup, so this benchmark cannot measure user approval, recovery or authorization. [Separate tests](../../CONTRIBUTING.md#approval-and-recovery) cover those behaviors.
