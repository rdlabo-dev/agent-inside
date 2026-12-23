# Quick Start · TypeScript

Build a booking tool and use it **in your app**, **in chat** and **through MCP**.

## 1. Create a tool

A booking for two costs `$100`. Change it to four at `$50` per guest. This example updates only a local variable. No model or API key required.

```sh
npm install @agent-inside/core zod
```

<!-- quickstart ts -->

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const booking = { guests: 2 }
const total = (guests: number) => guests * 50

const updateBooking = tool({
  id: 'booking.update',
  description: 'Change the number of guests on my booking',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.string(),
  execute({ guests }) {
    booking.guests = guests
    return '$' + total(guests)
  },
})

const result = await updateBooking({ guests: 4 })
console.log(result) // $200
```

The tool updates the booking immediately and returns the new total. Its `id` stays the same when you add approval.

## 2. Control access with `enabled`

Who can change this booking? Let `enabled` check the guest’s permission before the tool runs.

```diff
  const updateBooking = tool({
    id: 'booking.update',
+   enabled: (guest: { canChange: boolean }) => guest.canChange,
    description: 'Change the number of guests on my booking',
```

Your app supplies the signed-in guest as `context`.

```diff
- const result = await updateBooking({ guests: 4 })
+ const result = await updateBooking({ guests: 4 }, { context })
```

If `context.canChange` is `false`, the SDK raises `Error: Access denied` and the booking stays unchanged.

## 3. Preview the change

Even an authorized guest may want to see the new total first. Add `preview` to the same tool. The code that updates the booking stays the same.

```diff
    enabled: (guest: { canChange: boolean }) => guest.canChange,
+   preview: ({ guests }) => ({
+     revision: String(booking.guests),
+     summary: 'Change my booking?',
+     changes: { guests, total: total(guests) },
+   }),
    description: 'Change the number of guests on my booking',
```

Each of the three examples below starts with the same booking for two. The guest sees this offer before anything changes.

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

For real bookings, [check the revision and save once per action ID](approval.md#define-an-action) in your service.

## 4. Call the tool directly

With `preview` in place, a form can request a change. Pass the guest count to `updateBooking` with [storage scoped to the guest](approval.md#thread-storage).

```ts
const result = await updateBooking({ guests: 4 }, { context, storage })
```

While `result.status` is `pending`, display `result.summary`, `result.changes`, any warnings and the expiry. Only after the guest chooses **Approve**, send the displayed offer’s ID.

```ts
if (result.status === 'pending') {
  const next = await updateBooking({
    actionId: result.actionId, action: 'approve', context, storage,
  })
}
```

Send `reject` if the guest declines. If `next.status` is `pending`, display the new offer and wait for a fresh decision with its new `actionId`.

## 5. Use the tool in chat

With a [configured model](agent.md), the agent gets the party size from the guest’s message.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { updateBooking }, version: 'booking-v1' })
const result = await agent.run('Change my booking to four.', { context, storage })
```

[Try it in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval). Choose **Approve** on the `$200` offer. The demo raises the price to `$220` before the SDK rechecks the offer. The tool and arguments stay the same. The guest approved `$200`, so **Writes** stays at 0. Choose **Approve $220** to save once or **Decline** to keep the original booking.

## 6. Expose the tool over MCP

An MCP client supplies the arguments. Your [host app](mcp.md#approve-a-change-in-the-host) supplies scoped storage and asks the guest to decide.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant', version: 'booking-v1',
  tools: { updateBooking },
  storage: storageFor,
  async approve({ context, ...offer }) {
    return confirmBookingChange(offer, context)
  },
})
```

Pass the authenticated guest’s `context` to `server.handle` on each request. Your app implements the storage and confirmation callbacks.

[Tool options](tools.md) · [Approval and storage](approval.md) · [Runtime support](../README.md#runtime-support)
