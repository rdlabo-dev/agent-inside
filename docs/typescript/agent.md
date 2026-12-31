# Agents (TypeScript)

Agent Inside comes with a built-in [agent harness](../concepts/agent-loop.md).

The harness coordinates the model and tools as they work through a request. Here’s what happens when someone asks, “Can you seat four tonight?”

1. The agent sends the user’s message and the available tool definitions to the model.
2. The model selects the availability tool `tables` and proposes the arguments `{ guests: 4 }`.
3. The agent checks access and validates the arguments against the tool’s schema. It runs `tables` and sends the result `['19:00', '20:00']` back to the model.
4. The model uses that result to answer, “We have tables at 7 pm and 8 pm.”

If the model needs another tool, the agent repeats the process. This cycle of asking the model what to do and running the tools it selects is the agent loop.

Agent Inside runs the loop for you. Pass a model and [the `tables` tool](README.md#define-a-tool) to `createAgent()`.

```ts id=agent-create-agent
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const agent = createAgent({
  model: openai('gpt-4.1'),
  tools: { tables },
})
```

<!-- text=agent-async -->
This guide explains how to configure `createAgent()`, run the agent, and continue a conversation.

## Configure an agent

<!-- text=agent-options -->
| Property | Purpose | In this example |
| --- | --- | --- |
| `model` | Propose tool calls and turn their results into answers | Use the model returned by `openai()` |
| `tools` | Register the tools the agent can call | Register `tables` to check availability |
| `plugins` | [Add a calculated fact after a lookup](#add-a-calculated-fact-after-a-lookup) | Omit for ordinary lookups |
| `limits` | [Limit steps](#limit-steps-per-question) per question | Keep the default of five |
| `router` | [Choose a classifier](#route-questions-by-difficulty) for a three-tier model | Omit it for a single model |
| `version` | Check that the tool contract still matches when resuming a saved operation | Omit it for lookups. Set it for [booking changes](approval.md#request-approval-in-chat) |
| `logger` | Record model and tool calls | [Enable logging](#log-calls-and-token-usage) as needed |

## Run the agent

Call `agent.run()` each time the user sends a message. To continue the conversation, pass the `threadId` from the previous result.

Suppose two friends join the party after the user checks availability for four.

> User — Can you seat four tonight?
>
> Agent — We have tables at 7 pm and 8 pm.
>
> User — What about six?
>
> Agent — We can seat six at 8 pm.

Here’s how to represent that exchange in code.

```ts id=agent-conversation
const messages = ['Can you seat four tonight?', 'What about six?']

let threadId: string | undefined

for (const message of messages) {
  const reply = await agent.run(message, {
    storage,
    threadId,
  })
  threadId = reply.threadId

  if (reply.status === 'completed') {
    console.log(reply.output)
  }
}
```

A thread is a single conversation. On the first call, `threadId` is `undefined`, so the SDK creates a thread. The second call uses the ID from the first response. That gives the model enough context to interpret “What about six?” as a question about tonight’s availability.

The `for` loop simulates the user sending messages. In a chat app, run the body of the loop whenever a message arrives.

A turn starts when the user sends a message and ends when the agent responds. This conversation has one thread and two turns. Each turn runs the agent loop described above.

<!-- text=agent-run-options -->
| Property passed to `agent.run()` | Value |
| --- | --- |
| `storage` | The same conversation store for both calls |
| `threadId` | `undefined` on the first call, then the thread ID from the first response |

### Track the agent loop

Call `agent.stream()` to follow a question through the agent loop. The stream reports progress and can also show the user a draft as the model writes it.

```diff id=agent-progress
- const reply = await agent.run(message, {
-   storage,
-   threadId,
- })
+ const streamed = agent.stream(message, { storage, threadId })
+ let draft = ''
+ for await (const event of streamed.stream) {
+   if (event.type === 'progress') {
+     console.log(message, event.stage, event.description ?? '')
+     continue
+   }
+   draft = event.type === 'reset' ? '' : draft + event.text
+   console.log(draft)
+ }
+ const reply = await streamed.result
```

Append each `text` chunk to the draft. If the model starts a tool call after writing a preamble, `reset` clears that draft. Replace it with the final result when the turn finishes. If the turn fails, discard the draft.

For “What about six?”, a single call to `tables` produces this sequence.

| Stage | What the agent does |
| --- | --- |
| `generate` | Send the question and available tools to the model and ask for the next step |
| `tool` | Stream or build the selected tool call |
| `read` | Call `tables` to check availability |
| `generate` | Send the result to the model and ask for an answer |

During the first `generate` stage, the model proposes calling `tables` with `{ guests: 6 }`. During the second, it turns `['20:00']` into a reply.

<!-- text=agent-stream-close -->
Call `await streamed.close()` if you stop consuming events before the stream finishes. It cancels the turn and waits for cleanup. Breaking out of `for await` also closes the TypeScript stream iterator.

### Retrieve a conversation

When the user reopens the chat, call `agent.restore()` to retrieve the [chat history](../reference/typescript-storage.md#what-restore-returns).

```ts id=agent-restore
if (threadId) {
  const { history } = await agent.restore(threadId, { storage })
  for (const message of history) {
    const speaker = message.role === 'user' ? 'User' : 'Agent'
    console.log(speaker, message.content)
  }
}
```

The `history` field contains both questions and answers in chronological order. Use `role` to choose the speaker’s chat bubble and `content` for its text.

The `agent.restore()` method calls neither the model nor the tools. The times shown reflect availability when the user asked.

To continue chatting, pass the same store and thread ID to `agent.run()`. It loads the history automatically.

### Let the model choose between tools

Let the same chat answer “How many guests are on booking B42?” Define `getBooking` to look up the signed-in user’s own booking. In this example, user U1 booked a table for two under B42.

The model extracts the booking ID from the question. Your app supplies the authenticated user’s ID and permissions to the tool through `context`.

```ts id=agent-get-booking
import type { ToolContext } from '@agent-inside/core'

type Context = {
  userId: string
  permission: 'none' | 'readonly' | 'readwrite'
}

const context: Context = { userId: 'U1', permission: 'readonly' }

const getBooking = tool({
  description: 'Look up the guest count and total in dollars by booking ID',
  enabled: (context: Context) =>
    context.permission === 'readonly' || context.permission === 'readwrite',
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int().describe('Party size'), total: z.number().describe('Total in USD') }),
  execute: ({ bookingId }, { context }: ToolContext<Context>) => {
    if (context.userId !== 'U1' || bookingId !== 'B42') {
      throw new Error('Booking not found')
    }
    return { guests: 2, total: 100 }
  },
})
```

Register `tables` and `getBooking`, then ask how many people are on the booking.

```ts id=agent-booking-agent
const bookingAgent = createAgent({
  model: openai('gpt-4.1'),
  tools: { tables, getBooking },
})

const bookingReply = await bookingAgent.run('How many guests are on booking B42?', { context, storage })
if (bookingReply.status === 'completed') {
  console.log(bookingReply.output)
}
```

The agent replies, “Booking B42 is for two guests.” Try the earlier availability questions with the same agent. The model proposes a different call depending on the question.

| User’s question | Proposed tool | Arguments |
| --- | --- | --- |
| Can you seat four tonight? | `tables` | `{ guests: 4 }` |
| What about six? | `tables` | `{ guests: 6 }` |
| How many guests are on booking B42? | `getBooking` | `{ bookingId: 'B42' }` |

Your app doesn’t have to parse each question and route it to a function.

## Extend the agent

Suppose the user selects four guests on the booking screen. Should the tool always use four, or should the model interpret the question in light of that selection?

<!-- text=agent-hints -->
| Property | Purpose | Booking screen example |
| --- | --- | --- |
| [`context`](tools.md#2-pass-app-data-through-context) | Give the tool values the app has decided | Check availability for exactly four guests |
| `instructions` | Tell the model how to make a decision | Use the selected party size as the starting point for changes |
| [`timeZone`](../reference/context.md#local-time) | Give the model the local date, time and weekday | Interpret “tomorrow” in the venue’s time zone |
| `ephemeral` | Give the model information for this question | Use the current selection of four to interpret “What if two more join us?” |

### Give the model instructions

Use `instructions` to give the model rules to follow. For example, tell it what to do when the party size is unclear.

```ts id=agent-instructions
const instructions = [
  'Use the party size selected on the booking screen as the starting point for changes.',
  'If the party size is unclear, ask the user.',
].join('\n')

const answer = await agent.run('What time can you seat us tonight?', {
  storage,
  instructions,
})
if (answer.status === 'completed') {
  console.log(answer.output)
}
```

> How many people are in your party?

The question doesn’t specify a party size, and the model hasn’t seen the selection on the screen, so it asks.

### Give the model information from your app

A user selects four guests and asks, “What time can you seat us tonight if two more join us?” Pass the current selection in `ephemeral` so the model can work out the party size.

```ts id=agent-ephemeral
const selected = await agent.run('What time can you seat us tonight if two more join us?', {
  storage,
  instructions,
  ephemeral: { guests: 4 },
})
if (selected.status === 'completed') {
  console.log(selected.output)
}
```

> We can seat six at 8 pm.

The model adds two to the selected four and proposes calling `tables` with `{ guests: 6 }`. The booking screen still shows four.

If the lookup must always use the exact number confirmed on screen, include that number in `context` and read it inside the tool.

The SDK doesn’t send `context` directly to the model. Use `context` for values your app decides and `ephemeral` for information the model should interpret on this turn. Send the current selection again if the next question needs it.

### Attach images and PDFs

Find the name of a dish by comparing a photo with the restaurant’s menu. Pass the photo and a PDF of the menu together in `files` when you call `agent.run()`.

Validate the file types and sizes in your app. Check that all models that answer questions [support the formats](../reference/typescript-inputs.md#check-file-support-before-sending).

<!-- text=agent-attachment-data -->
In this example, `photoBytes` is a `Uint8Array` containing the JPEG data, and `menuPdf` is a `File` containing the menu.

```ts id=agent-attachments
const photo = { mediaType: 'image/jpeg', data: photoBytes }
const files = [photo, menuPdf]
const match = await agent.run('Which menu item matches the photo?', {
  storage,
  files,
})
if (match.status === 'completed') {
  console.log(match.output)
}
```

> The dish in the photo matches the Margherita pizza on the menu.

The thread doesn’t store attachments. To ask about the photo again, attach it to the next question.

### Add a calculated fact after a lookup

First check the [tool definition](tools.md). Give each quantity a clear name, unit and scope in the public output schema. If the app already computes the answer, return it there. Try the agent with those tools alone. Stop here if it answers reliably.

For example, the booking lookup above returns the party size and the total in dollars. Suppose your model sometimes miscounts when arranging guests in pairs. A local calculator can supply just the pairing result. It adds no model call. The model still gets the original record, and the app saves that record unchanged.

<!-- text=agent-plugin-install -->
If you already have a trusted calculator, pass it alongside the same tools. With your model, `getBooking` tool and `guestPairs` calculator, use `createAgent({ model, tools: { getBooking }, plugins: [guestPairs] })`. Compare the same questions with and without that option.

<details>
<summary>Write and test a local calculator</summary>

Ask “Can every guest on booking B42 sit in a pair?” with the same authenticated context as above. If the model looks up B42, the calculator receives the party size and adds `all paired` for the two guests. Asking for the total leaves the request unchanged. The standalone check below uses five guests to test the other outcome.

```ts id=agent-plugin
import type { ReadFactsPlugin } from '@agent-inside/core'

const guestPairs = {
  id: 'guest-pairs',
  matchesField(question, _field, description) {
    return question === 'Can every guest on booking B42 sit in a pair?' && description === 'Party size'
  },
  provideReadFacts({ values }) {
    if (values.some(n => n.includes('.'))) return
    return values.map(n => Number(n) % 2 === 0 ? 'all paired' : 'one left over')
  },
} satisfies ReadFactsPlugin

const reading = {
  question: 'Can every guest on booking B42 sit in a pair?', field: 'guests',
  description: 'Party size', values: ['5'],
}
if (guestPairs.matchesField(reading.question, reading.field, reading.description)) {
  console.log(guestPairs.provideReadFacts(reading)?.[0]) // one left over
}
```

- Give the calculator a stable, unique ID. Start with a lowercase English letter and use lowercase letters, digits and single hyphens between words. Keep the version in the package. Return one nonblank string per value synchronously, or return `undefined` to skip. Keep both methods deterministic and free of side effects.
- The SDK considers described numeric fields in a record, an array of records or an array inside a record. Values are nonnegative decimal strings in call and row order. Every calculator must match a field before it receives any values.
- A new lookup starts the calculation again from all eligible original readings in this turn. Missing values, multiple matching columns, competing replies and an oversized request leave the ordinary request intact. A callback that throws or returns malformed data loses its contribution. Other calculators can still supply a single valid answer.
- Only use in-process code you trust with the full question, field descriptions and selected values. The SDK checks access before callbacks and inference. Only new authorized reads are eligible, including in a resumed conversation. Incomplete batches, turns with actions, files, screen data and typed responses skip calculation.

</details>

### Get a typed response

To populate a selection field with the dish name, specify a schema in `output`. You can then read the name directly from the result. Change the previous call to let `dishName` be `null` when nothing matches.

```ts id=agent-structured-output
const dish = await agent.run('Which menu item matches the photo? Return null for the name if none match.', {
  storage,
  files,
  output: z.strictObject({ dishName: z.string().nullable() }),
})
if (dish.status === 'completed') {
  console.log(dish.output.dishName ?? 'No match')
}
```

For a match, you might see `Margherita`. You can also use `output` with plain text questions that have no attachments.

## Choose a model for the task

The following settings are optional. Start with the availability agent from the beginning of this guide. Use `model` to change providers and `router` to choose which model classifies each question when using tiers.

### Switch providers

Keep `tables` registered and change the model. To use Google, install `@ai-sdk/google` and set the `GOOGLE_GENERATIVE_AI_API_KEY` environment variable.

```ts id=agent-provider
import { google } from '@ai-sdk/google'

const gemini = google('gemini-2.5-flash')
const alternate = createAgent({ model: gemini, tools: { tables } })
```

### Route questions by difficulty

Checking availability takes less planning than organizing a dinner around schedules and budgets. Configure three tiers in `model` to let the agent choose a model for each question. This is called routing. Register [both tools from the earlier example](#let-the-model-choose-between-tools).

```ts id=agent-routing
const routed = createAgent({
  model: {
    routine: openai('gpt-4.1-nano'),
    reasoning: openai('gpt-4.1-mini'),
    advanced: openai('gpt-4.1'),
  },
  router: gemini,
  tools: { tables, getBooking },
})

await routed.run('When can you seat us tonight if two more join booking B42?', { context, storage })
```

The `gemini` model from the previous example classifies each question by difficulty. It sees only the current question during classification. Conversation history, attachments, and tool definitions stay out of this step.

| Tier | Typical task | Example question |
| --- | --- | --- |
| `routine` | Look up one fact | Can you seat four tonight? |
| `reasoning` | Compare results or use one result in a second lookup | When can you seat us tonight if two more join booking B42? |
| `advanced` | Plan around multiple constraints | Plan three days of dinners within our budget and account for everyone’s preferences. |

Suppose the classifier assigns the second question to `reasoning`.

1. `gpt-4.1-mini` proposes `getBooking`, and the agent looks up the party size for booking B42.
2. After learning that B42 is for two, the same model proposes calling `tables` with `{ guests: 4 }`.
3. The model uses the result to reply, “We can seat four at 7 pm or 8 pm.”

If a proposal needs revision, the agent may switch to a higher tier during the same turn. See [model selection](../reference/typescript-models.md#how-the-sdk-selects-a-model) for the detailed rules.

The agent classifies each new question, even in the same thread. The extra model call counts toward the [token budget](#set-a-token-budget).

A single model handles every question directly. When you configure three tiers, you can supply a separate lightweight model as `router`. Only classification uses it. If you omit it, `routine` handles classification. The `routine` model also handles history compression.

[Providers and routing](../reference/typescript-models.md)

## Manage agent runs

Even one availability check can involve separate model calls to select a tool and generate the answer. Start by measuring the tokens used for one question.

### Log calls and token usage

Read `result.usage` after `agent.run()` or after awaiting a stream’s result. `requests` counts model calls in this turn, including routing, compression and retries. With a single model, a lookup followed by an answer takes two requests. Tool execution itself adds none.

Check `usage.inputTokens`, `usage.outputTokens` and `usage.totalTokens` independently. A missing or invalid count makes that field `undefined` for the turn. Some providers report only a total. Calls without model requests, including `restore`, return zero counts. The SDK keeps usage out of saved threads, HTTP responses, server-sent events and MCP responses.

<!-- text=agent-logging -->
Pass `console` as the `logger` to `createAgent()` to log model and tool calls.

```ts id=agent-logger
const traced = createAgent({
  model: openai('gpt-4.1'),
  tools: { tables },
  logger: console,
})
await traced.run('Can you seat four tonight?', { storage })
```

<!-- text=agent-log-record -->
Suppose the first generation uses 320 tokens and the second uses 270, for a total of 590. Look for these values in the logs.

```json
[{"event":"generate","tokens":320},{"event":"turn","operation":"run","totalTokens":590}]
```

The `tokens` field counts tokens for one model call. The `totalTokens` field covers the entire turn.

### Limit steps per question

By default, the agent can take up to five steps per question. The model can request independent lookups together. The SDK runs them in order and sends the results back together. Each lookup uses one step. Lookups beyond the limit do not run. If your agent often needs to [read several pages](../reference/context.md#pagination), set `limits.maxSteps` to an integer from 1 to 255 when you create it.

```ts id=agent-step-limit
const search = createAgent({
  model: openai('gpt-4.1'),
  tools: { tables },
  limits: { maxSteps: 10 },
})
```

The limit resets for every question through `run()`, `stream()` or `handle()`. A correction uses another step. Model routing, history compression and approval decisions use no steps.

If the last step completes a lookup or repeats a lookup already answered this turn, the model gets one more request to answer without tools. It can explain a gap or ask for clarification. With a limit of 1, a single model uses two requests for an availability lookup and the answer. A direct reply or a change proposal needs no extra generation.

If the agent needs another step, the SDK raises `AgentError` with `reason` set to `max_steps`. The token budget still applies to every request, including the final answer.

### Set a token budget

To budget 4,000 tokens for one question, set `tokenBudget` when calling `agent.run()`.

```ts id=agent-token-budget
const limited = await agent.run('Can you seat four tonight?', {
  storage,
  tokenBudget: 4000,
})
```

The SDK checks usage before each model call. If you’ve used 3,900 tokens and the next call uses 200, the total reaches 4,100. If the agent needs another call, the SDK stops the turn and raises `AgentError` with `reason` set to `limit` and `limitReason` set to `token_budget`.

With a budget, a malformed token count (such as a negative number) stops the turn with the same error before the SDK uses that response to call a tool or save an answer. Discard any streamed draft on `reset`. If the provider omits usage and the total cannot be determined, the current response can still be used, but the SDK blocks another model call. Without a budget, an invalid count makes the total unknown and the turn can continue.

### Set a timeout

Stop the lookup and notify the user if the agent hasn’t responded within 15 seconds.

```ts id=agent-timeout
const timeout = AbortSignal.timeout(15_000)
try {
  const reply = await agent.run('Can you seat four tonight?', { storage, signal: timeout })
  if (reply.status === 'completed') {
    console.log(reply.output)
  }
} catch (error) {
  if (error !== timeout.reason) {
    throw error
  }
  console.warn('The request timed out.')
}
```

<!-- text=agent-timeout -->
`AbortSignal.timeout()` takes milliseconds. If your tool calls an external API, pass the `signal` that `execute` receives to `fetch()` so the request can stop too.

### Cancel a request

Let users cancel an availability check while they wait for an answer.

```ts id=agent-cancel
const controller = new AbortController()
const pending = agent.run('Can you seat four tonight?', {
  storage,
  signal: controller.signal,
})

// When the user cancels
controller.abort()

try {
  const reply = await pending
  if (reply.status === 'completed') {
    console.log(reply.output)
  }
} catch (error) {
  if (!controller.signal.aborted || error !== controller.signal.reason) {
    throw error
  }
  console.log('Availability check canceled.')
}
```

<!-- text=agent-cancel -->
Calling `controller.abort()` signals the agent through `signal`. The expression `await pending` throws the reason for the cancellation.

A write that has already started, such as a booking change, can still complete. [Check the original operation](approval.md#recover-when-no-response-arrives-after-approval) before retrying.

[Add a cancel button in the browser](../examples/http.md#add-a-cancel-button)

### Handle a stopped turn

If the first lookup fails, the model may lack the context to interpret “What about six?” Update the `for` loop in [Run the agent](#run-the-agent) to check why the turn stopped before sending another question.

```ts id=agent-errors
import { AgentError } from '@agent-inside/core'

for (const message of messages) {
  try {
    const reply = await agent.run(message, { storage, threadId })
    threadId = reply.threadId

    if (reply.status === 'completed') {
      console.log(reply.output)
    }
  } catch (error) {
    if (!(error instanceof AgentError)) {
      throw error
    }

    if (error.reason === 'thread_conflict' && threadId) {
      const saved = await agent.restore(threadId, { storage })
      console.log(saved.history)
    } else if (error.reason === 'limit') {
      console.warn(error.limitReason)
    } else {
      throw error
    }
    break
  }
}
```

| `reason` on `AgentError` | What your app should do |
| --- | --- |
| `thread_conflict` | Show the latest history. If you can’t retrieve it, check the user’s access and the thread ID. |
| `limit` | If `limitReason` is `request_size`, shorten the input. For `token_budget`, inspect usage before changing the budget. |

In either case, avoid automatically resending the same question.

## Summary

The agent can now answer “What about six?” using conversation history. With four guests selected on screen, “What if two more join us?” triggers the same lookup for six. Neither case requires a change to `tables`.

You can also route questions by difficulty and manage execution time and token usage while keeping the same tools.

To continue conversations across server restarts, see [Storage](storage.md).
