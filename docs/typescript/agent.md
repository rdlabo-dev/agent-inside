# Agent · TypeScript

## Create a chat

Use `tables` and `storage` from [Quick Start](README.md#1-call-a-tool-directly). Install `@ai-sdk/openai` and set `OPENAI_API_KEY` on the server. Hosted requests may incur charges.

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const model = openai('gpt-4.1')
const agent = createAgent({ model, tools: { tables } })
const reply = await agent.run('A table for four tonight?', { storage })
if (reply.status === 'completed') console.log(reply.output)
```

> We have tables at 7 PM and 8 PM.

## Connect your app

### Give instructions and pass screen data

The guest has selected four seats at the West venue. Pass those selections for this turn with `ephemeral`. Use `instructions` for your app’s rules.

```ts
const answer = await agent.run('What times are available here?', {
  storage,
  instructions: 'Use the 24-hour clock.',
  ephemeral: { venue: 'West', guests: 4 },
})
```

Both fields are visible to the model. Keep permissions and database access in [tool context](tools.md#check-access-with-enabled-and-context). Scope the lookup to the authorized venue in your service.

<a id="files"></a>
<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

### Attach a photo and a menu

Use a model and reviewer that accept JPEG and PDF. Check file type and size before sending JPEG bytes (`photoBytes`) and a PDF `File` (`menuPdf`). Attach them again if a later turn needs them.

<a id="output"></a>
<a id="request-a-typed-reply"></a>

### Get a typed reply

Ask which dish matches the photo. Set `output` to get a dish name your app can display.

```ts
const dish = await agent.run('Which dish on the menu is in this photo? Return null for the name if there is no match.', {
  storage,
  files: [{ mediaType: 'image/jpeg', data: photoBytes }, menuPdf],
  output: z.strictObject({ dishName: z.string().nullable() }),
})
if (dish.status === 'completed') {
  console.log(dish.output.dishName ?? 'No match')
}
```

A match prints `Margherita`, for example. Omit `output` for plain text or `files` for a typed reply to a text question.

## Serve chat over HTTP

### Add an authenticated route

Authenticate the caller, enforce CSRF protection and check access to the requested thread. In Hono, have middleware provide the caller’s context and scoped storage.

```ts
app.post('/chat', c => agent.handle(c.req.raw, { context: c.get('context'), storage: c.get('storage') }))
```

### Send a question

Send `Content-Type: application/json` to the same POST route for the first question and each follow-up. Use the `threadId` returned by the first request.

```json
{"question":"A table for four tonight?"}
```

```json
{"threadId":"<returned UUID>","question":"What about six?"}
```

### Display progress

Send `Accept: text/event-stream`. Display each `progress` event, then handle the final `result` or `error`. The answer arrives in the result.

```text
event: progress
data: "generate"

event: result
data: {"status":"completed","output":"We have a table at 8 PM."}
```

[HTTP requests, events and limits](../reference/http.md)

## Choose models

<a id="connect-a-model"></a>

### Switch providers

Keep `tables` and change the connection. For Google, install `@ai-sdk/google` and set `GOOGLE_GENERATIVE_AI_API_KEY`.

```ts
import { google } from '@ai-sdk/google'

const gemini = google('gemini-2.5-flash')
const alternate = createAgent({ model: gemini, tools: { tables } })
```

### Route questions by difficulty

Use a small model for routine lookups and a more capable one for complex requests. Provide all three tiers to enable routing.

```ts
const routed = createAgent({
  model: {
    routine: openai('gpt-4.1-nano'),
    reasoning: openai('gpt-4.1-mini'),
    advanced: openai('gpt-4.1'),
  },
  tools: { tables },
})
```

### Choose a reviewer

If the guest asks for four seats and the model proposes six, the reviewer can reject the call before it runs. To have Google check the OpenAI model’s proposals, reuse `gemini` from above.

```ts
const reviewed = createAgent({ model, reviewer: gemini, tools: { tables } })
```

[Providers, routing and review](../reference/typescript-models.md)

## Manage a run

### Log calls and track token usage

A logger records tool calls, review decisions and reported token usage. Look for `tokens` per model call and `totalTokens` on the turn. This example sets a 4,000-token budget and a 15-second timeout.

```ts
const traced = createAgent({ model, tools: { tables }, logger: console })
const replyWithBudget = await traced.run('A table for four tonight?', {
  storage, tokenBudget: 4000, signal: AbortSignal.timeout(15000),
})
```

A single response can exceed the remaining budget. The SDK checks usage before the next call.

### Cancel a request

To cancel from the UI, pass an `AbortController` signal and call `abort()` on the controller. If a write has started, [check the original operation](approval.md#if-the-reply-is-lost) before retrying.

### Handle a stopped turn

Catch `AgentError` and inspect `reason`. For `limit`, check `limitReason` to distinguish a large request from an exhausted token budget. For `thread_conflict`, restore the thread before continuing. Handle exceptions from your own service separately.

[Agent API](../reference/typescript-agent.md) · [Stop reasons](../guides/recovery.md#stopped-turns) · [Log fields](../guides/context.md#observing-calls)
