# Run options

A lookup from a booking screen may need a shorter deadline than a background
report. Set limits for the current request. Apply [user limits](usage.md#per-user-allowances) in your app.
See the [type-checked example](invocation.mts) for the full setup.

## Set limits for one run

```ts
const agent = createAgent({ model, tools });
const defaults = { instructions: 'Report exact counts.', onEvent: observe };

const turn = await agent.run(message, {
  ...defaults,
  limits: { maxSteps: 3, maxOutputTokens: 800, tokenBudget: 8000 },
  signal: request.signal,
});
```

`limits.tokenBudget` applies to the entire invocation. Your app owns cumulative usage.
`signal` allows external cancellation. Never copy untrusted JSON into
these options. Derive the limits on the server.

| Limit | What it counts |
| --- | --- |
| `tokenBudget` | [Remaining tokens](usage.md) for this run. Zero skips inference. A response may cross the threshold. |
| `maxParallelReads` | Independent reads in one step. The default is one. Choose a positive value your services can handle. |
| `maxToolOutputBytes` | [Tool results per model input](context.md#limits-between-steps), minimum 128 bytes. |
| `maxSteps` | Generation attempts (default five, zero skips generation) including drafts, corrections and transport retries. |
| `maxOutputTokens` | Per-generation provider cap, including summary generation. Custom direct transports must declare and implement support. |
| `maxRetries` | Recovery attempts across retryable generation failures, default one. Zero disables transport recovery. Review corrections still count against steps. |
| `timeoutMs` | Cooperative deadline starting before queueing. The first deadline or caller cancellation wins. |

Set `limits: { timeoutMs: 5000 }` for five seconds including queue time.
Pass the signal to downstream services. The runtime waits for outstanding
work to settle. Cancellation cannot undo a dispatched write.
[Recover the original run](execution.md) before trying again.

## Parallel reads

Set `maxParallelReads: 3` when your services can handle three independent
reads together. The model decides whether to batch. The runtime validates
and reviews the entire batch before dispatch. Reviews run sequentially.
Results retain proposal order even when calls finish out of order.
A failed read leaves siblings in flight until they settle.

## Supply temporary screen data

Pass `ephemeral: { screen: 'inventory' }` for up to 16 KiB of model-visible
JSON. Resupply it each turn. The model may copy it into a saved answer
or tool argument. Keep private services in `context`.

## Get a typed result

Use the [table lookup schema](structured.md) for `run` or `runStreamed`.
For HTTP, select public fields synchronously on success, for example
`turn.toResponse({ serialize: ({ options }) => ({ options }) })`.
Return plain JSON. Use `turn.toResponse()` for errors and interruptions.
For a typed [action reply](confirmation.md#action-replies), return a JSON
string matching the schema from `reply`.

## Observe one lifecycle

[Observe events](api.md#observing-a-run) with `onEvent`. A rejected batch
emits `tool.rejected` with a reason before dispatch. A failure after
dispatch uses `tool.completed`. Check the final status for interruptions.

## Correct a running task

```ts
const execution = thread.runStreamed('Analyze wine sales');
const accepted = execution.steer('Only French wines');
const turn = await execution.result;
```

The handle belongs to one in-process invocation. A correction becomes user
input at the next inference boundary. It invalidates a stale proposed write
or answer, including any pending review. Earlier reads remain evidence. After a correction
the model can repeat a read with the same arguments. Recovery only reuses
results obtained since the latest applied correction. All attempts consume the same
limits. A successful `steer` queues the instruction. Once a write
or final reply is being dispatched, steering returns false. A later request
can use a new turn. Use `execution.cancel()` for cooperative cancellation.
A cancellation cannot roll back an operation already dispatched. Authenticate
the owner before forwarding any live controls. Never share a handle between users.
