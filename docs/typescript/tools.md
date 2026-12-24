# Tool · TypeScript

`tool()` wraps an app operation in a function that checks its inputs and outputs. You can call it directly, let a chat agent call it or expose it to an MCP client. All three paths use the same definition and access check.

<a id="what-is-a-tool"></a>

## Define a tool to look up a booking

A guest asks “How many people are on booking B42?” The caller supplies the booking ID. Your app supplies `context` with the guest’s permissions and authorized bookings, plus `storage` scoped to that guest. Here booking B42 has two guests and costs $100.

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

type Guest = {
  canView: boolean
  findBooking: (bookingId: string) => { guests: number; total: number }
}

const getBooking = tool({
  id: 'booking.get',
  description: 'Get the guest count and total in dollars for a booking by ID',
  enabled: (guest: Guest) => guest.canView,
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
  execute: ({ bookingId }, { context }) => context.findBooking(bookingId),
})

const booking = await getBooking({ bookingId: 'B42' }, { context, storage })
console.log(booking) // { guests: 2, total: 100 }
```

### Identify the tool with `id`

`booking.get` identifies the same operation across requests. The ID is optional for a lookup and required for a tool that asks for approval. The key in `tools` gives the model and MCP client the name to call.

### Describe when to call the tool with `description`

Tell the model and MCP clients what the tool does and when to use it. “by ID” distinguishes this lookup from a search for available tables. Naming the currency makes the total easier to interpret.

### Check access with `enabled` and `context`

The SDK passes your app’s `context` to `enabled` before running the lookup. With `canView: false`, the call rejects with `Error: Access denied`. Derive permissions from the authenticated request and recheck access in your service.

### Define the arguments with `inputSchema`

The SDK validates the caller’s arguments before running your code. The model sees that `bookingId` is a required string. That helps it put “B42” in the right field when proposing a call.

### Define the public result with `outputSchema`

The built-in chat adapter includes the output schema in the tool description. Seeing `guests` and `total` helps the model choose this tool for a headcount or price question. Return only the fields the caller may see. The SDK validates the result before passing it on. Here the guest count and total are public to the caller. Keep private details such as staff notes out of the result.

### Run your operation with `execute`

`execute` receives the validated arguments. Your app’s `findBooking` must look up the ID within the guest’s authorized bookings. A handler can return a value or a promise.

## How access differs by caller

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `true` | Allowed | Available | Available |
| `false` | Denied | Hidden | Hidden |
| Function | Allowed if true | Visible if true | Visible if true |

Use `enabled: true` for public data. For private data, keep the permission check in the tool even when the app also hides the corresponding button.

## Use the same tool three ways

### Call the function directly

`getBooking({ bookingId: 'B42' }, { context, storage })` separates the booking ID from the app’s trusted options. The example returns two guests and a total of $100.

### Let a chat agent call the tool

Use the same `getBooking` with a [configured model](models.md#connect-a-model). Running this example with a hosted model may incur charges.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { getBooking } })
const result = await agent.run('How many guests are on booking B42?', { context, storage })
if (result.status === 'completed') console.log(result.output)
```

The reply should say that the booking is for two guests.

### Expose the tool to an MCP client

Your app’s `storageFor` selects the store for a guest. Pass the authenticated context to `server.handle` on every request.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { getBooking },
  storage: storageFor,
})

const response = await server.handle(request, { context })
```

The client calls `getBooking` with `{"bookingId":"B42"}`. Only your host supplies `context` and the storage factory.

When you register multiple tools, both constructors infer a context that satisfies all of them. If another tool needs `venueId`, supply it alongside `canView` and `findBooking`. Use [`ToolServices<typeof tools>`](../reference/@agent-inside.core.md#toolservices) to name the combined type.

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

The [approval guide](approval.md#define-an-action) walks through the complete booking change, from the first offer to recovery.

## API reference

### `tool()` properties

| Property | Type | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `id` | string | Actions | None | Stable identifier, unique within a registry. |
| `description` | string | Yes | — | Explain when to call the tool. |
| `enabled` | Boolean or function | MCP | [By caller](#how-access-differs-by-caller) | Check the caller’s context. |
| `inputSchema` | Object schema | Yes | — | Validate arguments. |
| `outputSchema` | Schema | Yes | — | Validate the public result. |
| `preview` | Function | Actions | No approval step | Compute an [offer](approval.md#define-an-action) without writing. |
| `execute` | Function | Yes | — | Run the operation with validated arguments. |

The returned function exposes `id`, `description`, `enabled`, `inputSchema` and `outputSchema`. See the [TypeScript signatures](../reference/@agent-inside.core.md#tool).

### Arguments to `preview` and `execute`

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

`getBooking({ bookingId: 'B42' }, { context, storage })` returns the validated output. You can pass `logger`, `signal` and `storage`. A direct read never accesses the store.

#### Request approval

`updateBooking({ guests: 4 }, { context, storage })` returns a [Result](agent.md#result). When its status is `pending`, display the offer. Submit JSON arguments. The SDK saves the original input and validates it again on approval.

#### Approve or reject

`updateBooking({ actionId, action: 'approve', context, storage })` returns a [Result](agent.md#result). Pass a single object and omit the original arguments. Use `'reject'` if the guest declines. A new `pending` result requires another decision. Only `executed` confirms a write.

#### Restore

`updateBooking.restore(threadId, { context, storage })` takes the thread ID (a string) as its first argument. It returns the saved result or `null` when the thread has no current operation.

#### Execute immediately

The `preview` function in a tool definition computes an offer. The `preview: false` call option skips that step. Only trusted host code may set it when the app authorizes immediate execution.

For example, `updateBooking({ guests: 4 }, { context, storage, preview: false })` requires a handler that accepts writes without a revision or action ID. The [approval example](approval.md#define-an-action) deliberately rejects such calls. Omit `version` and `approvalTimeoutMs`. The call returns validated output or `{ status: 'not_executed' }`. Use [approval with storage](approval.md) when you need durable recovery.

### Schemas

Direct reads accept [Standard Schema V1](../concepts/standards.md#standard-schema-and-json-schema), including async validators. For chat, structured output and MCP, choose a schema that also implements Standard JSON Schema V1. `agent.handle` uses the same tool schemas as `agent.run`.

- Model inputs use draft-07. Tool results and MCP use draft-2020-12.
- Zod input objects reject unknown keys. Configure other validators to reject extra fields when required.
- Keep transforms deterministic and their output representable as a schema. Action inputs can transform to valid `Date` objects or plain JSON values.
