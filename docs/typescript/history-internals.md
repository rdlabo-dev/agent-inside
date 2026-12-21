# History and retries with AI SDK models

For a follow-up question, start with [threads or explicit history](context.md).
Use this page to investigate missing details, repeated model calls or a growing store.

## When a summary replaces history

The [compaction planner](../../sdk/typescript/core/src/context/compaction.ts)
protects the latest three turns. It schedules a batch once six older turns
accumulate or their escaped JSON reaches 4 KiB. Each batch covers up to
eight turns with a 12 KiB target. An oversized turn is split at Unicode
code point boundaries for generation.

The [review loop](../../sdk/typescript/core/src/loop/decisions.ts) checks
each draft against the source, including corrections and dated facts.
A draft must be nonempty and at most 1,200 Unicode code points. Each part
needs an explicit acceptance. A rejection, cancellation or exhausted
allowance leaves the previous checkpoint in place.

Inspect `compaction` on the final `compact` trace entry. The candidate
must advance `through` and reduce the serialized history message
(`afterBytes < beforeBytes`), including escaping, the JSON envelope and
retained user statements. A complete draft that already fails the size
check without any prior constraints skips review. A reviewer rejection
records the proposed size with the prior constraints and `accepted: false`,
even if the draft would shrink history. An incomplete fragment has no
whole-handoff measurement. These sizes cover history alone. Even a rejected
candidate incurs [usage](usage.md). Keep policy and exact record IDs in
your application. A summary may omit a detail.

## Snapshot compatibility

The shape stays at `schemaVersion: 1`. A checkpoint can retain eight distinct
user constraints of up to 1,024 Unicode code points each. For example, 513
🍷 characters fit now but take 1,026 UTF-16 code units. Earlier builds
can reject that snapshot with `Invalid thread snapshot`.

Keep each thread on one build during a rolling upgrade. Use separate
storage namespaces for the two versions. Before rolling back, drain pending
approvals and reconcile uncertain writes on the build that owns them.
Keep the newer snapshots isolated and start fresh threads on the older
build. Do not truncate constraints or restore a stale approval to retry a write.

## When generation can retry

The [generation gate](../../sdk/typescript/core/src/loop/generation.ts)
checks replay safety, cancellation, remaining steps, tokens and
[`maxRetries`](invocation.md#set-limits-for-one-run) (default one).
The retry repeats inference on the same model. It never dispatches a
previous tool call again.

| Provider failure | [Recovery rule](../../runtime/src/engine.rs) |
| --- | --- |
| Context overflow | Retry only if [reducing evidence or removing pending dialogue](../../sdk/typescript/core/src/context/live-history.ts) produces a smaller prompt. Keep the checkpoint and current request. |
| Transient error | Wait 100 ms when no delay is supplied. A supplied delay must be an integer from 0 through 1,000 ms. |
| Rate limit | Require an explicit delay in the same range. |
| Authentication, invalid input or unknown failure | Stop. |

Check `usage.calls` for each attempt. Treat missing charges as unknown.
If a connection failed after dispatching a write, [recover the operation](confirmation.md)
before considering a new request.

## Read a past observation

“Why did you say 11 bottles earlier?” needs the record behind that reply.
Keep a map of observations for the authorized owner, shop and conversation.
Pass it as `context.counts` for this turn. Use a separate read for current stock.

```ts
import { tool } from '@agent-inside/core';
import { type ToolContext } from '@agent-inside/core/tools';
import { z } from 'zod';

type Context = { counts: ReadonlyMap<number, { total: number }> };
const explainCount = tool({
  description: 'Read a count from a past reply. Use null if the turn is unknown.',
  inputSchema: z.strictObject({ readTurn: z.int().nonnegative().nullable() }),
  execute({ readTurn }, { context }: ToolContext<Context>) {
    const row = readTurn === null ? undefined : context.counts.get(readTurn);
    return row ? String(row.total) : 'Count unavailable.';
  },
});
```

An unknown turn returns no count. Never substitute another observation.
[Check access](tools.md#offer-a-tool-only-when-it-is-available) before exposing the read.

## Measure persisted history

Run `npm run eval:history` at the repository root. The [offline fixture](../../eval/history.mjs)
adds a 1,000-byte field to each read, restarts between samples and checks
the oldest observation, message count and checkpoint.

| Turns | Snapshot bytes | Dialogue bytes repeated in recent and pending messages |
| --- | --- | --- |
| 40 | 46,162 | 95 |
| 100 | 115,093 | 95 |

The repeated byte count excludes tool observations. Retained observations
keep growing even as the prompt shrinks. Measure your own payloads before
choosing a [storage policy](store-recipes.md#json-storage).
