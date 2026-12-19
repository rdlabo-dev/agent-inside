# Usage and cost

How many tokens did one answer use? A single availability check can require
several model calls. Set an allowance for the whole turn and account for
review as well as generation. To measure the overhead for the same task,
[compare model calls and latency with AI SDK](../../eval/README.md#compare-with-ai-sdk).

## Per-user allowances

Compute the remaining tokens in your application for each run. Use a trusted
account balance and include concurrent requests in that calculation.

```ts
const limitTokens = Math.max(0, user.tokenLimit - user.usedTokens);
const turn = await agent.run(question, { limitTokens });
const used = turn.usage.totalTokens;
```

Omit `limitTokens` for no per-run token limit. Zero skips inference.
A zero limit still allows an explicitly approved action to finish without inference.
The count includes classification, generation, review and compaction.
A response can cross the threshold. Record its full usage, even on a
`budget_exceeded` stop. A `null` total means the count is unknown.
Reconcile it with the provider before reusing capacity.

For concurrent requests, reserve capacity atomically in your application
before starting each run. Record usage on failure and cancellation as well.
Keep billing periods and balances separate from conversation state.
Use provider quotas for hard spending limits. Set `limits.maxOutputTokens`
to cap the output of each generation.

### Read the provenance of a charge

Inspect each server-side entry in `turn.usage.calls`. A token count and
its dollar price have independent sources.

| Field | reported | estimated | unknown |
| --- | --- | --- | --- |
| `usageStatus` | Provider count | Explicit adapter estimate | Incomplete or absent count |
| `costStatus` | Supplied charge | Rate calculation | No usable price |

An explicit zero is valid. An incomplete token report makes the public
`usage.totalTokens` null, including in HTTP replies and completion events.

A reported price and a token count are independent. If a provider omits a
price, supply per-million rates on the model connection to estimate cost.
An unpriced call makes the total cost unknown.

## Per-attempt usage records

Read `result.usage.entries` on the server. Each immutable record carries a logical
`runId` and a unique `id`. Deduplicate deliveries by record ID. A recovery can
share the run ID and add new work. A repeated receipt adds no work.

- Model records use the stage as the metric, for example `model.generate`.
  The unit is `token`. With `status: 'unknown'`, quantity is a known lower bound
  or null when no count was reported. Check status before summing amounts. The detailed token breakdown stays in `usage.calls`.
- A `tool.dispatch` counts one attempt to invoke the tool handler, including
  requests that pause for approval. Replaying a cached read adds no dispatch.
  A dispatch count alone cannot establish a successful write or billable action.
- A model cost, when available, includes a decimal USD amount and its own
  status. Missing cost means unpriced. An explicit amount of `"0"` means zero.

Public HTTP responses omit these records.
