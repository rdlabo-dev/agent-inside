# Quick Start · TypeScript

Define a tool once, then call it directly, from a chat agent or through an MCP server. All three use the same permission check and approval rules.

## 1. Create a tool

`tool()` turns an app operation into a callable function. The SDK checks the arguments against `inputSchema`, calls `execute` and checks the result against `outputSchema`.

Here, a restaurant charges `$50` per guest. The example changes a booking from two guests to four without a model or API key. Create one store with `memoryStorage()` for this guest and booking. Once you add `preview`, the store keeps the offer until the guest decides.

```sh
npm install @agent-inside/core zod
```

<!-- quickstart ts -->

```ts
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const storage = memoryStorage()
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

Calling `updateBooking` updates the booking immediately and returns `$200`. The next two steps add a permission check and a chance to review the price.

## 2. Control access with `enabled`

Use `enabled` to control who can run a tool. When calling the tool, your app can pass the signed-in user’s ID or permissions in `context`. The SDK calls `enabled` with that context.

```diff
  const updateBooking = tool({
    id: 'booking.update',
+   enabled: (guest: { canChange: boolean }) => guest.canChange,
    description: 'Change the number of guests on my booking',
```

Return `true` to allow the call or `false` to deny it. For this local example, define `context` before the call. In your app, derive permissions from the authenticated guest.

```ts
const context = { canChange: true }
```

```diff
- const result = await updateBooking({ guests: 4 })
+ const result = await updateBooking({ guests: 4 }, { context })
```

If `canChange` is `false`, the direct call raises `Error: Access denied` before the booking changes.

## 3. Preview the change

A guest may have permission to change a booking and still want to check the price. Add `preview` to pause for approval before the update runs.

```diff
    enabled: (guest: { canChange: boolean }) => guest.canChange,
+   preview: ({ guests }) => ({
+     revision: String(booking.guests),
+     summary: 'Change my booking?',
+     changes: { guests, total: total(guests) },
+   }),
    description: 'Change the number of guests on my booking',
```

Return a short `summary` and the proposed `changes` for the guest to review. The SDK uses the private `revision` to detect changes to the booking. Here, only the guest count can change.

Reset the booking to two guests. Pass the `storage` from step 1 so the SDK can save the offer until the guest decides.

```diff
- const result = await updateBooking({ guests: 4 }, { context })
- console.log(result) // $200
+ const result = await updateBooking({ guests: 4 }, { context, storage })
+ console.log(result.status) // pending
```

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

For a real booking, include every condition that affects the offer in the revision. [Check it again when saving](approval.md#define-an-action) and write at most once per action ID.

## 4. Approve a direct tool call

When `result.status` is `pending`, the booking still has two guests. Show `result.summary`, `result.changes`, any warnings and the expiry. If the guest chooses Approve, pass the displayed offer’s `actionId` back to the same function.

```ts
if (result.status === 'pending') {
  const next = await updateBooking({
    actionId: result.actionId, action: 'approve', context, storage,
  })
}
```

Use `reject` if the guest declines. If `next.status` is `pending` again, show the new offer and wait for a fresh decision using its new `actionId`. Only `executed` confirms the update.

If the next request can reach another instance or the app can restart, [choose a shared or persistent store](storage.md#sharing-and-persistence).

## 5. Use the tool in chat

Start again with a booking for two. Register `updateBooking` in `tools` so your [configured model](models.md#connect-a-model) can propose a guest count from a message. Reuse the same `context` and `storage`. Use the same `version` when reopening saved offers.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { updateBooking }, version: 'booking-v1' })
const chatResult = await agent.run('Change my booking to four.', { context, storage })
```

If `chatResult.status` is `pending`, [send the guest’s decision to `agent.run`](approval.md#confirm-or-decline) with that offer’s ID.

[Try it in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval). Choose Approve on the `$200` offer. The demo raises the price to `$220` just before the SDK checks the offer again.

The tool and its arguments are unchanged. The new price still needs approval because the guest agreed to `$200`. The booking stays unchanged until the guest approves `$220`.

## 6. Expose the tool over MCP

With the booking back at two guests, register the same tool on an [MCP server](mcp.md#approve-a-change-in-the-host) so a client can request a booking change. The client supplies the guest count. MCP takes a function that returns the store. This demo serves just one guest. For multiple guests or bookings, [select the store from the authenticated caller’s context](storage.md#access-control) on every request.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant', version: 'booking-v1',
  tools: { updateBooking },
  storage: () => storage,
  async approve({ context, ...offer }) {
    return confirmBookingChange(offer, context)
  },
})
```

Pass the caller’s `context` to `server.handle`. Your app’s `confirmBookingChange` asks the guest to approve or decline.

[Tool options](tools.md) · [Storage](storage.md) · [Approval](approval.md) · [Runtime support](../README.md#runtime-support)
