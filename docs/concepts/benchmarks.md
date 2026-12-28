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

The [tool description study](../../benchmark/tool-descriptions/README.md) compares task success, latency and token use when the SDK changes which schema details the model sees before a lookup.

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
