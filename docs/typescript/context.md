# History and recent messages

Use a [thread](conversations.md) for follow-ups. If your app owns the
transcript, supply the completed exchanges for this request.

## Application-owned history

Use the `agent` from the [first conversation](README.md#ask-about-a-table).
Replace the first run with this call. In your app, load
the authenticated owner’s public question and answer pairs in question order.

```ts
const result = await agent.run('For six?', {
  prior: [['A table for four tonight?', '7 or 8 pm']],
});
console.log(result.finishReason, result.text);
```

Expect only 8 pm. The earlier question tells the agent that “For six?”
still refers to tonight. This direct run leaves storage to your app.

Pass current permissions and private services in `context` on each call.
Treat client-supplied text as untrusted dialogue. A transcript cannot
restore an approval, prove a price or grant access. If part of the
conversation is missing, ask for clarification before acting.

## Longer conversations

The AI SDK path fits dialogue and selected observations into 16 KiB.
The newest three turns stay outside the summary. Once older text reaches
six turns or 4 KiB, [compaction](../../sdk/typescript/core/src/context/compaction.ts)
summarizes it in batches. A draft that cannot reduce the history size can skip review. A rejected
summary leaves the previous checkpoint in place.

Keep the [whole snapshot](store-recipes.md#json-storage). `state.history`
can abbreviate long messages. `state.pending` and `state.recent` retain
verbatim text beyond the reviewed `state.checkpoint`. Inspect `compaction`
in the trace. See [how a summary is accepted](history-internals.md#when-a-summary-replaces-history)
and [measure storage growth](history-internals.md#measure-persisted-history).

## Limits between steps

Live tool results have a separate 16 KiB budget per model input, or 24 KiB
by default for managed cursor pages. Adjust `limits.maxToolOutputBytes`
(minimum 128). Newer results take priority. Ask the tool for an aggregate
if you need a total from omitted rows.

For AI SDK and direct models, `createAgent({ model, tools, modelInputBytes })` takes a map of model IDs to serialized
message byte limits. Reserve space for schemas, framing and output. The
runtime reduces large results, drops older dialogue in whole pairs and
stops before inference if required input still cannot fit. A bounded retry
after overflow can reduce the prompt without replaying tools.
See [retry conditions](history-internals.md#when-generation-can-retry) and [usage](usage.md).

## Check a fresh lookup

Run [the history example](../../examples/typescript/history.mjs) with
`node examples/typescript/history.mjs`. The transcript says 11 bottles.
Expect `Fresh lookup red: 12 bottles` from the current stock service.
To explain the difference, [read a saved observation by turn](history-internals.md#read-a-past-observation).
