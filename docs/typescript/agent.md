# Agent · TypeScript

## Create a chat

This chat uses your restaurant’s [`tables` lookup](tools.md#wrap-a-lookup). Install `@ai-sdk/openai` and set `OPENAI_API_KEY` on the server. Hosted requests may incur charges.

```ts
import { createAgent, memoryStorage } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const storage = memoryStorage()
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
if (answer.status === 'completed') console.log(answer.output)
```

> At West, we have tables for four at 19:00 and 20:00.

Both fields are visible to the model. Keep permissions and database access in [tool context](tools.md#check-access-with-enabled-and-context). Scope the lookup to the authorized venue in your service.

<a id="files"></a>
<a id="send-an-image"></a>

### Identify a dish from a photo

Validate uploads in your app and choose a model and reviewer that support the file types you send. Start with the JPEG bytes from the guest’s upload.

```ts
const photo = { mediaType: 'image/jpeg', data: photoBytes }
const description = await agent.run('What dish is this?', { storage, files: [photo] })
if (description.status === 'completed') console.log(description.output)
```

<a id="send-multiple-files"></a>

### Attach a photo and a menu

To match the photo to a menu item, send both files in one turn. Attach the files again whenever another turn needs them.

```ts
// menuPdf is the uploaded PDF File
const files = [photo, menuPdf]
const match = await agent.run('Which menu item matches the photo?', { storage, files })
```

<a id="output"></a>
<a id="request-a-typed-reply"></a>

### Get a typed reply

For a menu picker, replace the last call with one that returns a name or a missing match.

```ts
import { z } from 'zod'

const dish = await agent.run('Which dish on the menu is in this photo? Return null for the name if there is no match.', {
  storage,
  files,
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

[Send two questions from the browser](../guides/http.md#ask-a-question) to `POST /chat`. The second request carries the first reply’s `threadId`. Check that “What about six?” returns only 20:00. Start a new chat by omitting the ID.

### Display progress

Send `Accept: text/event-stream`. Display each `progress` event, then handle the final `result` or `error`. The final event contains the answer. Progress reports stages without streaming individual tokens.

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

For example, a generation can use 320 tokens while the entire turn, including review and a second generation, uses 790. Look for these fields in the logs.

```json
[{"event":"generate","tokens":320},{"event":"turn","operation":"run","totalTokens":790}]
```

A single response can exceed the remaining budget. The SDK checks usage before the next call.

### Cancel a request

To cancel from the UI, pass an `AbortController` signal and call `abort()` on the controller. If a write has started, [check the original operation](approval.md#if-the-reply-is-lost) before retrying.

### Handle a stopped turn

For a follow-up, keep the original thread ID. If another request updated the conversation, reload the saved history before asking the guest to continue.

```ts
import { AgentError } from '@agent-inside/core'

if (reply.threadId) {
  try {
    const next = await agent.run('What about six?', { storage, threadId: reply.threadId })
    if (next.status === 'completed') console.log(next.output)
  } catch (error) {
    if (!(error instanceof AgentError)) throw error
    if (error.reason === 'thread_conflict') {
      const saved = await agent.restore(reply.threadId, { storage })
      console.log(saved.history)
    } else if (error.reason === 'limit') {
      console.warn(error.limitReason)
    } else {
      throw error
    }
  }
}
```

For `request_size`, shorten the input. For `token_budget`, review usage before changing the budget. If restore also fails, check the guest’s scope and thread ID before retrying.

[Agent API](../reference/typescript-agent.md) · [Stop reasons](../guides/recovery.md#stopped-turns) · [Log fields](../guides/context.md#observing-calls)
