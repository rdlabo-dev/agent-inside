# Benchmarks

Does a review prevent a wrong call often enough to justify another model request?

Consider a customer who corrects “blue” to “red”. A correct final answer can hide an unnecessary lookup of blue stock. The [comparison](../../test/compare.mjs) records the reply and the service calls separately.

| Run | What it can tell you |
| --- | --- |
| Scripted | Whether the harness blocks a seeded mistake and accounts for calls. Token counts are synthetic. |
| Live | How often a model succeeds, how many tokens it uses and how long the task takes under the tested conditions. |

Compare the native AI SDK with the workspace build and, optionally, a separate checkout of `main`. Keep the model and tasks fixed. Report failed cases, unexpected calls and missing usage alongside latency and token counts.

[Reproduce the comparison](../../BUILD.md#offline-comparison-and-playground). Live runs are opt-in and incur model charges.
