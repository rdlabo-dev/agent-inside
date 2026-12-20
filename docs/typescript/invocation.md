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
| `maxToolOutputBytes` | Byte ceiling for a tool response before paging. |
| `maxSteps` | Generation attempts including drafts, corrections and transport retries. |
| `maxOutputTokens` | Per-generation provider cap, including summary generation. Custom direct transports must declare and implement support. |
| `maxRetries` | Recovery attempts across retryable generation failures, default one. Zero disables transport recovery. Review corrections still count against steps. |
| `timeoutMs` | Cooperative deadline starting before queueing. The first deadline or caller cancellation wins. |

All providers default to five generation attempts. Set `maxSteps: 0` to
skip model calls. The maximum is 4,294,967,295. A workflow that reads two sources and
then writes an answer needs at least three generation attempts if each
read is proposed separately. A correction can consume another attempt.
Parallel reads can execute concurrently after individual reviews. Those
reviews run sequentially and also consume tokens.

Output caps and timeouts are positive safe integers. Timeouts must
fit a signed 32-bit timer. `maxToolOutputBytes` requires at least 128 bytes. Use `limits.maxSteps` and `limits.tokenBudget` per request. Misplaced limits are rejected before inference. Cancellation cannot roll back a write.
The runtime waits for outstanding work, even when a handler
ignores the signal. Pass the signal to downstream operations. Unrelated
model requests inside application tools are outside the runtime meter.

## Parallel reads

Set `limits: { maxParallelReads: 3 }` to allow up to three independent
read calls in a single model step. The default is one. Only opt in when
the services in your context support concurrent access. The model chooses
whether to batch. Validation and review cover every proposed read before
dispatch. A duplicate, denied or mixed batch cannot start a write or even
a partial read. I/O may finish out of order. The next model input and the
checkpoint retain proposal order. A failing read does not cancel siblings
already in flight. The turn waits for them to settle.

With one read per step, the OpenAI Chat and Responses SDK adapters request
one call at a time for local tools. The runtime still checks every proposal.
A read may supply just one piece of evidence. Its reviewer receives the
descriptions of supplied top-level arguments whose JSON values survive
validation unchanged. Describe units, offsets and exclusions on those fields.

## Get a typed result

```ts
const output = z.object({
  wines: z.array(z.object({ name: z.string(), remaining: z.number() })),
});

const turn = await agent.run('Which wines are low?', { output });
if (turn.finishReason === 'completed') {
  for (const wine of turn.output.wines) console.log(wine.name, wine.remaining);
}
```

The same schema works with `thread.run` and both `runStreamed` methods.
Checkpointed runs accept text only. Approval alone supports typed output.
Use a trusted Standard Schema validator with a Standard JSON Schema input
converter for Draft 2020-12. Zod 4.5.4 and later in the 4.x line provide both. With Valibot, pass
`output: toStandardJsonSchema(schema)` from `@valibot/to-json-schema`.
A missing converter fails before any model call.

Tool inputs use the same contract. Supply an object schema and keep the
transformed arguments object-shaped. Both chat and MCP advertise the fields
before transformation. The handler receives validated values. For example,
`inputSchema: toStandardJsonSchema(v.strictObject({ sku: v.string() }))`
rejects extra fields. Use deterministic transforms since a confirmed action
validates the stored input again before dispatch. The runtime supplies
the schema to the model and returns only a validated value. Invalid
candidates consume generation attempts. Keep validators and transforms free
of side effects. Ordinary replies have no independent factual review.

If a write is declined, the host reports that no action was taken. A fixed
message cannot satisfy a JSON output schema. Check the error result's
`text` for the notice. No partial `output` is returned.

A typed RunResult keeps raw text and parsed output on the server. On success,
select the public JSON body explicitly. The same rule applies to the final
result of a streamed run.

```ts
if (turn.finishReason === 'completed') {
  return turn.toResponse({ serialize: ({ wines }) => ({ count: wines.length }) });
}
return turn.toResponse();
```

Return JSON synchronously from `serialize`. Await any async work before calling
`toResponse()`. The selected value goes in `data`. The runtime adds public accounting and the thread ID in `meta`. Ordinary text, errors and interrupts keep
their default responses. Request handlers use the configured reply projection. All projections must return plain JSON values. Undefined object fields are omitted. The response data itself and array entries must be defined. Convert dates to strings explicitly.
For application-defined terminal operations use [structured replies](structured.md).

For a [chat Action](confirmation.md#action-replies) with an
`output` schema, return matching JSON from the tool's `reply` function,
for example `reply: result => JSON.stringify({ remaining: result.quantity })`.
The runtime validates this text directly.

## Observe one lifecycle

`stage.completed` reports each model attempt. `tool.completed.status`
distinguishes failure and confirmation. A pause ends with one
`run.completed` event whose status is `interrupted`. Only the trusted
RunResult and its HTTP projection contain the interrupt. See [events](api.md#observing-a-run).

### Pre-dispatch decisions

Server-side `onEvent` receives `tool.rejected` once per rejected proposal
batch, with a run ID and a reason only. Reasons include unavailable tools,
invalid arguments, multiple calls, a rejected review and exhausted budget.
No names or inputs are exposed to clients. A failure after dispatch uses
`tool.completed` instead. A failed attempt with no reliable count has
`usageStatus: 'unknown'` in `turn.usage.calls`. A partial count is a lower bound. A missing count makes
the public total `null`. Totals include retries and explicit adapter estimates. See [usage and cost sources](usage.md#read-the-provenance-of-a-charge).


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
