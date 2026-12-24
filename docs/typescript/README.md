# Quick Start · TypeScript

A guest with a booking for two asks “How much for four?” At $50 per guest, the answer is `$200`. Define the calculation once and use it directly in your app, in chat or through MCP. None of these calls changes the booking.

## 1. Call a tool directly

`tool()` wraps your calculation in a callable function. The caller supplies the number of guests. Your app supplies the price and the guest’s permissions in `context`. This direct call needs no model or API key.

<!-- quickstart ts -->

```ts
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const context = { canViewPrices: true, pricePerGuest: 50 }
const storage = memoryStorage()

const quoteBooking = tool({
  id: 'booking.quote',
  description: 'Estimate the booking total in dollars for a given number of guests',
  enabled: (guest: typeof context) => guest.canViewPrices,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.string(),
  execute: ({ guests }, { context }) => '$' + guests * context.pricePerGuest,
})

const result = await quoteBooking({ guests: 4 }, { context, storage })
console.log(result) // $200
```

Before calculating the total, the SDK checks `enabled` against the current `context`. If `canViewPrices` is false, the call stops before the guest sees a price.

`inputSchema` and `outputSchema` tell the SDK what to validate. They also help a model see that this tool takes a guest count and returns a price as text.

## 2. Use the tool in chat

With a [configured model](models.md#connect-a-model), the guest can ask in their own words. The model turns “four” into `{ guests: 4 }`. `quoteBooking` still calculates the price.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { quoteBooking } })
const reply = await agent.run('How much for four guests?', { context, storage })
if (reply.status === 'completed') console.log(reply.output)
```

The reply should say that four guests cost $200. Chat uses `storage` to save the conversation. The direct calculation leaves it untouched.

## 3. Expose the tool over MCP

An MCP client can call `quoteBooking` with `{"guests": 4}`. Your app’s `authenticatedGuest` supplies permissions and pricing for each request. `storageFor` selects the guest’s store.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { quoteBooking },
  storage: storageFor,
})

export async function handleMcp(request: Request) {
  const context = await authenticatedGuest(request)
  return server.handle(request, { context })
}
```

The server checks access and returns the same `$200` quote without calling a model or opening the store.

## What if the guest wants to change the booking?

“Change my booking to four” would raise the bill from $100 to $200. [Approval](approval.md) shows how to present that change and wait for the guest’s decision before saving it.

[Tool options](tools.md) · [Storage](storage.md) · [Chat](agent.md) · [MCP](mcp.md)
