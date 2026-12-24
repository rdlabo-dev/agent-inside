# Tool · TypeScript

## What is a tool?

`tool()` wraps an app operation in a function that checks its inputs and outputs. You can call it directly, let a chat agent call it or expose it to an MCP client. All three paths use the same definition and access check.

## Define a tool to look up a booking

A guest wants to know how many people are on their booking and what it costs. Start with a fixed booking for a local test. You can run this example with the [Quick Start dependencies](README.md#1-create-a-tool) and no API key.

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const getBooking = tool({
  description: 'Get the guest count and total in dollars for my current booking',
  inputSchema: z.object({}),
  execute: () => ({ guests: 2, total: 100 }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
})

const booking = await getBooking({})
console.log(booking) // { guests: 2, total: 100 }
```

### Describe when to call the tool with `description`

Tell the model and MCP clients what the tool does and when to use it. “My current booking” distinguishes this lookup from a search for available tables. Naming the currency makes the total easier to interpret.

### Define the arguments with `inputSchema`

The SDK validates the caller’s arguments before running your code. Here the guest has already selected a booking in your app, so the caller supplies an empty object. The next example shows how the app supplies the booking.

### Run your operation with `execute`

`execute` receives the validated arguments. Replace the fixed return value with a call to your existing service. The handler can return a value or a promise.

### Define the public result with `outputSchema`

Return only the fields the caller may see. The SDK validates the result before passing it on. Here the guest count and total are public to the caller. Keep private details such as staff notes out of the result.

## Control access

### Pass the selected booking in `context`

Your app authenticates the guest and determines which booking they can view. Pass that information in [context](../guides/context.md) on each call. The guest or model supplies only the arguments defined by `inputSchema`.

Keep the imports from the first example and replace the rest with the following snippets. The example uses test data. In your app, build a fresh context from the authenticated request and recheck access in your booking service.

```ts
type Guest = { canView: boolean; booking: { guests: number; total: number } }

const context: Guest = { canView: true, booking: { guests: 2, total: 100 } }
```

### Check permission with `enabled`

The SDK passes the current context to `enabled`. Return `true` to allow access or `false` to deny it.

```ts
const getBooking = tool({
  description: 'Get the guest count and total in dollars for my current booking',
  enabled: (guest: Guest) => guest.canView,
  inputSchema: z.object({}),
  execute: (_, { context }) => context.booking,
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
})
```

### How access differs by caller

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `true` | Allowed | Available | Available |
| `false` | Denied | Hidden | Hidden |
| Function | Allowed if true | Visible if true | Visible if true |

Use `enabled: true` for public data. For private data, keep the permission check in the tool even when the app also hides the corresponding button.

## Use the same tool three ways

### Call the function directly

Pass the arguments first and the options second. The empty object is still required because the lookup takes no arguments from the caller.

```ts
const booking = await getBooking({}, { context })
console.log(booking) // { guests: 2, total: 100 }
```

Try setting `canView` to `false`. The call rejects with `Error: Access denied` before `execute` runs. Set it back to `true` for the next examples.

### Let a chat agent call the tool

Use the same `getBooking` with a [configured model](agent.md#ask-about-available-tables). The key in `tools` gives the model the name `getBooking`. Running this example with a hosted model may incur charges.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { getBooking } })
const result = await agent.run('How many guests are on my booking?', { context })
if (result.status === 'completed') console.log(result.output)
```

The reply should say that the booking is for two guests.

### Expose the tool to an MCP client

Install [the MCP package](mcp.md). Register the tool once, then pass the incoming Fetch `request` and its authenticated context to `server.handle` in your route.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { getBooking },
})

const response = await server.handle(request, { context })
```

Return `response` from your route. Follow the [MCP client example](mcp.md#what-the-client-sees) with the name `getBooking` and arguments `{}`. The result should include `guests: 2` and `total: 100`.

When you register multiple tools, both constructors infer a context that satisfies all of them. If another tool needs `venueId`, supply it alongside `canView` and `booking`. Use [`ToolServices<typeof tools>`](../reference/@agent-inside.core.md#toolservices) to name the combined type.

## Request approval for a change

### What is an action?

Reading the guest count leaves the booking unchanged. Changing it can affect the price. Define a separate tool, `updateBooking`, with an `id` and a `preview` function to request approval before writing. The SDK calls this kind of tool an action. See the [booking change in Quick Start](README.md#3-preview-the-change). For a price estimate alone, use a read.

### Distinguish the registered name, `id` and `actionId`

| Identifier | Example | Purpose |
| --- | --- | --- |
| Registered name | `updateBooking` in `tools: { updateBooking }` | The name a model or MCP client calls. |
| `id` | `'booking.update'` | Identifies the tool across requests. Required for actions and optional for reads. |
| `actionId` | `result.actionId` | Identifies one pending offer. Use the ID of the offer the guest reviewed. |

Keep registration names and tool IDs stable when reopening saved conversations. An agent or MCP server rejects duplicate IDs, including those on reads.

### Show the proposed change with `preview`

Compute the offer without writing. Return a `summary`, the proposed `changes`, any `warnings` and a private `revision` covering all material terms. For example, if four guests cost $200, the revision must cover both the guest count and the price.

Pass [storage scoped to the guest and booking](storage.md#access-control) to keep the offer. If the price rises to $220 before approval, the same arguments now describe a different offer. Show the new terms and wait for a new decision.

### Apply the approved change with `execute`

For an approved write, the SDK passes the approved `revision` and `actionId` to `execute`. Your service must recheck access and the revision at commit and apply the change at most once per action ID. If the revision changed and the service wrote nothing, return `{ status: 'version_conflict' }`. The caller receives `{ status: 'not_executed' }`.

See the [complete action definition](approval.md#define-an-action), [approval and reapproval](approval.md#call-an-action-as-a-function) and [recovery after an uncertain write](approval.md#recover-an-uncertain-write).

## API reference

### `tool()` properties

| Property | Type | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `description` | string | Yes | — | Explain when to call the tool. |
| `inputSchema` | Object schema | Yes | — | Validate arguments. |
| `execute` | Function | Yes | — | Run the operation with validated arguments. |
| `outputSchema` | Schema | Yes | — | Validate the public result. |
| `enabled` | Boolean or function | MCP | [By caller](#how-access-differs-by-caller) | Check the caller’s context. |
| `id` | string | Actions | None | Stable identifier, unique within a registry. |
| `preview` | Function | Actions | No approval step | Compute an [offer](approval.md#define-an-action) without writing. |

The returned function exposes `id`, `description`, `enabled`, `inputSchema` and `outputSchema`. See the [TypeScript signatures](../reference/@agent-inside.core.md#tool).

### Arguments to `execute` and `preview`

Both handlers receive validated input first and an options object second. Both may return a promise.

| Option | Type | Available when |
| --- | --- | --- |
| `context` | App-defined | Supplied by your app for the current call. |
| `signal` | AbortSignal | When available for reads, previews and immediate writes. |
| `revision` | string | Approved writes only. Identifies the reviewed terms. |
| `actionId` | string | Approved writes only. Identifies the approved operation. |

Once an approved write starts, the SDK finishes recording its outcome even if the caller disconnects.

### Direct call options

| Option | Type | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `context` | App-defined | If needed | None | Current permissions and services. |
| `storage` | [ThreadStorage](storage.md) | Proposal, decision and restore | None | Keep offers and receipts for the authorized caller. |
| `version` | string | No | Tool’s `id` | Use the same contract version for proposal, decision and restore. |
| `preview` | Boolean | No | `true` | Request approval for a new action call. |
| `approvalTimeoutMs` | Integer | No | 900000 | Positive lifetime in milliseconds per offer. |
| `actionId` | string | Decision | — | Identify the displayed offer. |
| `action` | string | Decision | — | Pass `approve` or `reject`. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Observe the current call. |
| `signal` | AbortSignal | No | None | Request cancellation before commit. Omit on restore. |

### Direct call arguments and return values

Each call returns a promise. The examples below assume the app supplies the current `context` and, for saved actions, the same scoped `storage`.

#### Read

`getBooking({}, { context })` returns the validated output. Reads accept only `context`, `logger` and `signal`.

#### Request approval

`updateBooking({ guests: 4 }, { context, storage })` returns a [Result](agent.md#result). When its status is `pending`, display the offer. Submit JSON arguments. The SDK saves the original input and validates it again on approval.

#### Approve or reject

`updateBooking({ actionId, action: 'approve', context, storage })` returns a [Result](agent.md#result). Pass a single object and omit the original arguments. Use `'reject'` if the guest declines. A new `pending` result requires another decision. Only `executed` confirms a write.

#### Restore

`updateBooking.restore(threadId, { context, storage })` takes the thread ID (a string) as its first argument. It returns the saved result or `null` when the thread has no current operation.

#### Execute immediately

The `preview` function in a tool definition computes an offer. The `preview: false` call option skips that step. Only trusted host code may set it when the app authorizes immediate execution.

For example, `updateBooking({ guests: 4 }, { context, preview: false })` requires a handler that accepts writes without a revision or action ID. The [approval example](approval.md#define-an-action) deliberately rejects such calls. Omit `version` and `approvalTimeoutMs`. The call returns validated output or `{ status: 'not_executed' }`. Use [approval with storage](approval.md) when you need durable recovery.

### Schemas

Direct reads accept [Standard Schema V1](../concepts/standards.md#standard-schema-and-json-schema), including async validators. For chat, structured output and MCP, choose a schema that also implements Standard JSON Schema V1. `agent.handle` uses the same tool schemas as `agent.run`.

- Model inputs use draft-07. Tool results and MCP use draft-2020-12.
- Zod input objects reject unknown keys. Configure other validators to reject extra fields when required.
- Keep transforms deterministic and their output representable as a schema. Action inputs can transform to valid `Date` objects or plain JSON values.
