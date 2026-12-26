# Benchmarks

A user corrects “blue” to “red” and the assistant gives the correct stock count for red. Did it also look up blue along the way?

## Scripted scenarios

The [Promptfoo regression tests](../../CONTRIBUTING.md#scripted-regressions) check the answer and the sequence of lookups independently.

| Scenario | Expected calls |
| --- | --- |
| The user specifies red | Look up red once |
| The user omits the color | Wait for the user to specify a color before looking up stock |
| The model proposes blue after the user corrects it to red | Reject blue and look up red |

The scripts supply fixed responses and token counts. They show how the harness handles known errors. They cannot tell you how often a model makes those errors.

## τ-bench text-v1

By default, the live runner gives the same tasks to the Vercel AI SDK, the built-in τ-bench agent and Agent Inside. The official evaluator scores the results. To isolate the effect of tool review, compare Agent Inside with a configuration that accepts every proposal locally.

### Read the results

The [five-agent comparison](../../benchmark/results.md) shows how often each setup completed the same customer requests across six languages.

Compare successes and regressions on the same tasks in `comparison.json`. Consider token usage, elapsed time, and estimated agent cost alongside task completion. Treat missing measurements as unknown. Simulator and judge model costs are calculated separately.

### Reproduce a run

[Set up the pinned environment](../../benchmark/README.md), then run `npm run benchmark` to inspect the agents, models, and number of tasks. Only a [live comparison](../../benchmark/README.md#paid-comparison) incurs model charges. Compare results within the same profile and keep the versions and trial logs.

### Limitations

Only the simulator performs operations. The adapter exposes every operation as a lookup, so this benchmark cannot measure user approval, recovery, authorization, or answer review. [Separate tests](../../CONTRIBUTING.md#approval-and-recovery) cover those behaviors.
