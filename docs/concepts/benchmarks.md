# Benchmarks

Does reviewing a proposed call prevent enough mistakes to justify another model request? Compare task outcomes, token use and elapsed time under the same conditions.

## Scripted checks

A customer corrects “blue” to “red”. A correct final answer can hide an unnecessary lookup of blue stock. [Promptfoo regressions](../../BUILD.md#scripted-regressions-and-playground) check both the answer and the calls. Synthetic token counts test accounting only.

## τ-bench text-v1

The [comparison](../../BUILD.md#performance-on-τ-bench-text-v1) uses the official evaluator with custom orchestration. It compares Agent Inside, the Vercel AI SDK and the stock τ-bench agent. A separate variant accepts every proposed call to isolate the effect of tool review.

The simulator executes all operations. This setup does not exercise answer review, host authorization, human approval or recovery. Those have separate tests.

After setup, `npm run benchmark` previews the configuration. [Live trials](../../BUILD.md#paid-comparison) require explicit opt-in and incur charges.
