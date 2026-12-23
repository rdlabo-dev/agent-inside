# Quick Start · TypeScript

Build a booking tool and use it **in your app**, **in chat** and **through MCP**.

## 1. Create a tool

How much would a table for four cost at $50 per guest? Start with a price estimate. No model or API key required.

```sh
npm install @agent-inside/core zod
```

Save this as `lookup.mts` and run `node lookup.mts`.

<!-- quickstart ts -->

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const quote = tool({
  description: 'Estimate the booking total',
  inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
  outputSchema: z.string(),
  execute: ({ guests }) => '$' + guests * 50,
})

console.log(await quote({ guests: 4 })) // $200
```

You should see `$200`. Try two guests for `$100`.

## 2. Control access with `enabled`

Suppose only guests who can change the booking may see this quote. Add a rule that checks the signed-in guest.

```diff
  const quote = tool({
+   enabled: (guest: { canChange: boolean }) => guest.canChange,
    description: 'Estimate the booking total',
```

Pass the guest as `context`. For this test, simulate the permission in your file.

```diff
- console.log(await quote({ guests: 4 })) // $200
+ const context = { canChange: true }
+ console.log(await quote({ guests: 4 }, { context })) // $200
```

Run it again. You still get `$200`. Change `true` to `false` and the SDK raises `Error: Access denied` before calling your function.

## 3. Add a preview before saving

> Change my booking from two guests to four.

Turn the estimate into an action. Keep the access check. Give the action a stable `id` and use `preview` to show what will change.

The remaining snippets use your app’s [`Booking` service](approval.md#define-an-action) as `context`. Remove the test context and call from step 2. In this example, `context.quote` returns the offer. `context.change` rechecks access and the approved revision, saves once per action ID and returns a receipt.

```diff
- const quote = tool({
-   enabled: (guest: { canChange: boolean }) => guest.canChange,
+ import type { Booking } from './booking-service.js'
+ const updateBooking = tool({
+   id: 'booking.update',
+   enabled: (guest: Booking) => guest.canChange,
-   description: 'Estimate the booking total',
+   description: 'Change the number of guests on my booking',
    inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
-   outputSchema: z.string(),
+   outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
-   execute: ({ guests }) => '$' + guests * 50,
+   preview: ({ guests }, { context }) => context.quote(guests),
+   execute({ guests }, { context, revision, actionId }) {
+     if (!actionId) throw new Error('Approval required')
+     return context.change(guests, revision, actionId)
+   },
  })
```

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

## 4. Call the tool directly

A form already knows the guest count. Pass it to `updateBooking` with [storage scoped to the guest](approval.md#thread-storage).

```ts
let result = await updateBooking({ guests: 4 }, { context, storage })
```

While `result.status` is `pending`, display `result.summary`, `result.changes`, any warnings and the expiry. Only after the guest chooses **Approve**, send the displayed offer’s ID.

```ts
if (result.status === 'pending') {
  result = await updateBooking({
    actionId: result.actionId, action: 'approve', context, storage,
  })
}
```

Send `reject` if the guest declines. If you get another `pending` result, display the new offer and wait for a fresh decision with its new `actionId`.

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
