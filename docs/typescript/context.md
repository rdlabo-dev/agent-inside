# History and recent messages

Keep the guest’s first question and answer in a [thread](conversations.md)
so the next question can be as short as “For six?”. When your app already
owns the transcript, pass completed pairs directly.

```ts
const result = await agent.run('For six?', {
  prior: [['A table for four tonight?', '7 or 8 pm']],
});
```

Load pairs only for the authenticated owner. A direct run saves no history.
Fetch a new quote when the current price matters.

## Longer conversations

“Why did you say 12 yesterday when you now say 14?” requires both dated
observations. A fresh lookup gives today's number. The most recent chat
page may only mention delivery.

| View               | Default behavior                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `state.history`    | One entry per message, retaining the beginning and end of long text within 512 Unicode code points. Structured observations stay attached. |
| `state.pending`    | Verbatim messages after the accepted checkpoint and before the recent window.                                                              |
| `state.recent`     | The last six verbatim message strings, including confirmation and recovery turns.                                                         |
| `state.checkpoint` | A reviewed summary of earlier turns and the last reply it covers.                                                                          |
| Model input        | Restore the verbatim tail, select recent turns and dated observations, then pack the combined history under 16 KiB.                       |

Start a new
thread when you need a conversation without prior context.

Each completed user–assistant pair counts as one turn.
[Compaction](../../sdk/typescript/core/src/context/compaction.ts) keeps the
newest three turns outside the summary. It starts at six older turns or
4 KiB of serialized older text, whichever comes first. The byte count
includes UTF-8 JSON string encoding and one delimiter per entry.

The routine model merges a batch of up to eight entries into the last
checkpoint. If a single turn exceeds the batch size, the runtime splits
it at Unicode code point boundaries. Each part incurs its own generation
and Jev review against the source. The checkpoint advances only after
all parts pass. A missing or rejected verdict leaves the previous
checkpoint in place. The next request resumes at the same boundary. Persist the entire state. The compact index alone
cannot reconstruct the originals. Older states without `pending` remain
readable, but previously discarded text requires the original transcript.

## Application-owned history

For short conversations, join each authorized reply to its question by ID
and pass the completed pairs in question order using `prior`.

```ts
const turn = await agent.run(message, { prior: [['red', 'red: 11 bottles']] });
```

Only include public text. `prior` carries no evidence, checkpoints or pending decisions.

Use a durable [thread store](conversations.md) to retain validated evidence,
compact a long conversation or resume an operation. When migrating a transcript,
keep the original rows in the app and start a new thread. A standalone summary
cannot reconstruct a thread snapshot.

When only the device can decrypt a timeline, let the app load and display
the pages. Send only the pairs the person chooses to share. Validate them
as untrusted dialogue before passing them to `prior`. Never treat a client
summary as evidence or a grant. A missing page leaves a gap. Ask for
clarification or use a fresh lookup before comparing records.

## Limits between steps

Managed and structured assistants default to 16 KiB for live tool results per
model input. When all outputs are cursor pages, the managed default allows
three 8 KiB pages (24 KiB total). Set `limits.maxToolOutputBytes` to change it
(minimum 128). The runtime measures UTF-8 JSON bytes and prefers recent
whole results. Tool arguments, message framing and omission notices are
outside this budget. Generation and review see
`{ completed: true, outputOmitted: true, originalBytes }` for an omitted
success. Error details become `tool_error_details_omitted`.
Return an aggregate or a page of records when the answer needs those facts.
The local result and retention policy are unchanged.

For known model sizes, optionally set `model.modelInputBytes` to a map such as
`{ 'small-model': 32768, 'large-model': 131072 }`. Each generation checks
the selected model's serialized messages, including system instructions.
Leave room for tool schemas, provider framing and output when choosing
these byte ceilings. They do not estimate tokens. Unlisted models have no
additional ceiling. Only whole older pending turns can be dropped. The
checkpoint and current request stay intact. If required messages alone
exceed the ceiling, the request stops before inference.

### Recovery within a turn

A managed or structured turn can retry one generation once within
`maxSteps` and the remaining token allowance. It uses the same model and
never replays a tool handler. The retry counts toward usage and is disabled
when provider-executed SDK tools are offered. A reported context overflow
requires a smaller prompt with the optional backlog removed. A transient
failure uses a short delay. Rate limits require an explicit retry delay.
Delays over one second, authentication errors, invalid requests and unknown
failures stop recovery. Cancellation interrupts the wait. Reported usage
from failed attempts stays in `usage.calls`, with the normalized reason
in `failure`. An unreported charge remains unknown.

Use `limits.tokenBudget` with `run` or `runStreamed`.
At or above the threshold, the runtime stops starting further inference or
local actions. Zero disables work. A final answer already approved can return.
Check `turn.finishReason === 'budget_exceeded'` on Agent turns. Structured results expose `usage.budgetStopped`.
An in-flight request can exceed the threshold and its full reported usage
still counts. Keep provider output limits and account quotas separate.

### Acceptance and missing data

When the request exceeds the configured model input limit, the runtime
first shrinks registered tool results in order. A projection can preserve
scalar totals and mark the detail as omitted. If needed, the runtime drops
whole older dialogue pairs with a gap notice, then reduces remaining tool
details to completion notices. It stops if the protected input still cannot fit.

During summary review of a stored conversation, Jev also selects original
user statements that express constraints or corrections. The checkpoint
keeps selected statements in chronological order alongside the summary.
The model cannot supply replacement text. Newer corrections take precedence.
The runtime keeps the latest eight distinct selected statements of up to
1,024 UTF-16 code units each. Longer and older statements rely on the
reviewed summary. Selection depends on the reviewer.
Keep mandatory rules in application policy and exact IDs in private references.

The runtime compares the UTF-8 bytes of the escaped history message before
and after compaction. This measures the history portion only.
Inspect `compaction` on the final compact trace entry for a reviewed
candidate's sizes and acceptance. The runtime meters discarded work,
tries each batch once per request and keeps the old boundary on rejection.
A missing checkpoint target in a stored conversation blocks restoration and prevents automatic replacement. Repair the record before retrying.
Purge dependent summaries when deleting source records.

For encrypted conversations, set `expiresAt` to a trusted absolute Unix
millisecond deadline. Keep that deadline stable alongside the ciphertext.
The deadline binds the whole record. Missing or expired records return
undefined. Corruption rejects the load. This fixed conversation adapter
does not manage action claims. Never expire unresolved writes.

## Keep a long turn within the model window

Before dropping earlier pending dialogue, the runtime can compact large
read results in the active turn, oldest first. The projection marks omitted
data and keeps small scalar fields when they fit. It never slices a list
into an apparently complete result. A provider overflow can use the same
projection for a bounded retry. Calls, arguments, action receipts and the
original checkpoint remain intact. Review sees the reduced prompt too.

## Measure persisted history

Run `npm run eval:history` at the repository root. The offline fixture restarts the agent between samples and checks the oldest stock observation, message count and checkpoint. With a fixed 1,000-byte field per read, the encoded snapshot measured 46,162 bytes at 40 turns and 115,093 bytes at 100. At 100 turns, 95 bytes of serialized message content appeared again in the recent and pending arrays. This measures duplicate dialogue text only. Repeated tool results are separate observations. Decode timings depend on the machine.

Compaction bounds model input. Storage still grows with retained observations. Set a retention policy on the store and preserve unresolved writes and approvals.

### Corrections and past observations

The AI SDK chat path replays a contiguous suffix as dialogue. Earlier
unsummarized exchanges fit into a separate bounded backlog, newest first,
and are shown chronologically. A reviewed checkpoint represents older
dialogue. Dated observations may outlive the surrounding prose.
A gap or an inaccurate summary can hide a correction.
Ask for clarification or check a current record before relying on a past
value. See the [offline history example](../../examples/typescript/history.mjs).

[Developer guide](../README.md)

## Read the current selection or an earlier count

Use the same read tools for request-specific data. Supply only observations
authorized for the caller. Keep the history map in the application.

```ts
import { tool, ToolKind, type ToolContext } from '@agent-inside/core';
import { z } from 'zod';

type Context = { shop: string | null; counts: ReadonlyMap<number, { total: number }> };
const tools = {
  selectedShop: tool({
    kind: ToolKind.Read,
    description: 'Read the selected shop.',
    execute: (_, { context }: ToolContext<Context>) => ({ name: context.shop }),
  }),
  explainCount: tool({
    kind: ToolKind.Read,
    description: 'Explain a count from a past reply. Use null if the turn is unknown.',
    inputSchema: z.strictObject({ readTurn: z.int().nonnegative().nullable() }),
    execute({ readTurn }, { context }: ToolContext<Context>) {
      const row = readTurn === null ? undefined : context.counts.get(readTurn);
      return row ? String(row.total) : 'Count unavailable.';
    },
  }),
};
```

An unknown turn or explicit null never substitutes a different observation.
Use `enabled` to restrict availability.
