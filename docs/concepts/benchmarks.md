# Benchmarks

A customer corrects “blue” to “red”. The assistant reports the right stock count. Did it also look up the wrong product?

## Scripted checks

[Promptfoo regressions](../../BUILD.md#scripted-regressions-and-playground) check the answer and the sequence of lookups separately.

| Case | Expected calls |
| --- | --- |
| The customer asks for red | One red lookup |
| The color is missing | No lookup until the customer clarifies |
| The model proposes blue after a correction to red | Reject blue and look up red |

These checks use scripted replies and synthetic token counts. They show how the harness handles a known mistake. They cannot tell us how often a model makes it.

## τ-bench text-v1

The live comparison uses the official evaluator with custom orchestration. It runs the Vercel AI SDK, the stock τ-bench agent and Agent Inside against the same selection of tasks. To isolate tool review, compare Agent Inside with a variant that accepts every proposal locally.

### Reading the results

Compare paired successes and regressions in `comparison.json`. Check token usage, elapsed time and estimated agent cost alongside task outcomes. Missing measurements are unknown. Simulator and judge costs are separate.

### Reproduce a run

Follow the [pinned setup](../../BUILD.md#performance-on-τ-bench-text-v1). Run `npm run benchmark` to preview targets, models and task counts. Only [live trials](../../BUILD.md#paid-comparison) incur model charges. Compare targets within one profile and keep the versions and trial logs.

### Limits

Only the simulator performs operations. The adapter exposes them as reads, so this comparison cannot measure human approval, recovery, authorization or answer review. Those paths have [separate tests](../../BUILD.md#approval-and-recovery).
