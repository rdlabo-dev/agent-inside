# Use an existing function · TypeScript

<a id="what-is-a-tool"></a>

## Wrap a lookup

Suppose your restaurant already has this availability check.

```ts
function findTables(guests: number) {
  if (guests > 6) return []
  return guests <= 4 ? ['19:00', '20:00'] : ['20:00']
}
```

Keep the booking rules there. Give the function a description and schemas for its input and result so chat and MCP can call it.

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  description: 'Find tables tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => findTables(guests),
})

const times = await tables({ guests: 4 })
console.log(times.join(', ')) // 19:00, 20:00
```

## Check access with `enabled` and `context`

Availability is public. A booking belongs to a guest. Supply the guest’s permissions and lookup service from your app, so the caller only needs the booking ID.

```ts
type Guest = {
  canView: boolean
  findBooking: (bookingId: string) => { guests: number; total: number }
}

const getBooking = tool({
  description: 'Get the guest count and total in dollars for a booking by ID',
  enabled: (guest: Guest) => guest.canView,
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
  execute: ({ bookingId }, { context }) => context.findBooking(bookingId),
})

const context: Guest = {
  canView: true,
  findBooking: () => ({ guests: 2, total: 100 }),
}

const booking = await getBooking({ bookingId: 'B42' }, { context })
console.log(booking) // { guests: 2, total: 100 }
```

The SDK passes your app’s `context` to `enabled` before running the lookup. With `canView: false`, the call rejects with `Error: Access denied`. Derive permissions from the authenticated request and recheck access in your service.

The same rule hides the tool from chat and MCP when access is denied. Use an authenticated service in place of the sample data.

<a id="what-is-an-action"></a>

## Ask before making a change

Reading the guest count leaves the booking unchanged. Changing it can affect the price. Define a separate tool, `updateBooking`, with an `id` and a `preview` function to request approval before writing. The SDK calls this kind of tool an [action](approval.md#define-an-action). The [availability check in Quick Start](README.md) only reads data.

[Tool options and direct calls](../reference/typescript-tools.md)
