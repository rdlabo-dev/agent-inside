# Usage and cost

How many tokens did one answer use? A single availability check can require
several model calls. Set an allowance for the whole turn and account for
review as well as generation. To measure the overhead for the same task,
[compare model calls and latency with AI SDK](../../eval/README.md#compare-with-ai-sdk).

## Per-user allowances

For a single request with no concurrent work, compute the remaining tokens
from the authenticated user's balance. Use your session’s `user` and the
`agent` from the [table lookup](README.md#ask-about-a-table).

```ts
const limitTokens = Math.max(0, user.tokenLimit - user.usedTokens);
const turn = await agent.run('A table for four tonight?', { limits: { tokenBudget: limitTokens } });
const used = turn.usage.totalTokens;
```

Omit `limits.tokenBudget` for no per-run token limit. Zero skips inference.
A zero limit still allows an explicitly approved action to finish without inference.
The count includes classification, generation, review and compaction.
A response can cross the threshold. Record its full usage, even on a
`budget_exceeded` stop. A `null` total means the count is unknown.
Reconcile it with the provider before reusing capacity.

For concurrent requests, [reserve tokens atomically in your application](../architecture.md#account-for-usage-across-requests).
Pass a fresh allowance when a recovery can call the model again.
Set `limits.maxOutputTokens` to cap the output of each generation.

When streaming, await `stream.result` even if the client disconnects.
The `onEvent` observer receives `totalTokens` with `run.completed`.
Count each attempt once, even if both sources report the same work.

### Read the provenance of a charge

Inspect each server-side entry in `turn.usage.calls`. A token count and
its dollar price have independent sources.

A call's `usageStatus` identifies reported, estimated or unknown token counts.
An incomplete token report makes `usage.totalTokens` null, including in HTTP
replies and completion events. An explicit zero is valid.

When every call reports its charge, `usage.cost` sums those USD amounts.
A single missing charge leaves the total null. The app can estimate costs
separately using the counts in `usage.calls`.

## Per-attempt usage records

Read `turn.usage.entries` on the server. Each immutable record carries a logical
`runId` and a unique `id`. Deduplicate deliveries by record ID. A recovery can
share the run ID and add new work. A repeated receipt adds no work.

- Model records use the stage as the metric, for example `model.generate`.
  The unit is `token`. With `status: 'unknown'`, quantity is a known lower bound
  or null when no count was reported. Check status before summing amounts. The detailed token breakdown stays in `usage.calls`.
- A `tool.dispatch` counts one attempt to invoke the tool handler, including
  requests that pause for approval. Replaying a cached read adds no dispatch.
  A dispatch count alone cannot establish a successful write or billable action.
- A model cost, when available, includes a decimal USD amount. Missing cost means unpriced. An explicit amount of `"0"` means zero.

Public HTTP responses omit these records.
