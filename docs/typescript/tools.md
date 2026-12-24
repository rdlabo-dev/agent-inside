# Tools · TypeScript

<a id="what-is-a-tool"></a>

## Create a tool

### Wrap a lookup

Suppose your restaurant already has this availability check.

```ts
function findTables(guests: number) {
  if (guests > 6) return []
  return guests <= 4 ? ['19:00', '20:00'] : ['20:00']
}
```

Use the description to tell chat and MCP when to call the function. The schemas validate the guest count and the available times.

```ts
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  description: 'Find tables tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => findTables(guests),
})
```

### Test the lookup without a model

On SDK 0.6.1, omit `storage` from direct lookups.

```ts
const storage = memoryStorage()
const times = await tables({ guests: 4 }, { storage })
console.log(times.join(', ')) // 19:00, 20:00
```

<a id="check-access-with-enabled-and-context"></a>

## Context and access control

### Pass a service to a tool

Only the booking ID comes from the caller. Your app supplies permissions and a service scoped to the signed-in guest through `context`.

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

const booking = await getBooking({ bookingId: 'B42' }, { context, storage })
console.log(booking) // { guests: 2, total: 100 }
```

### Share one access rule

Set `canView` to `false`. Direct calls fail and the tool disappears from chat and MCP. MCP requires an explicit `enabled` rule, even for a public lookup.

In your app, derive permissions from the authenticated request. Check ownership in the booking service on every lookup.

## Use multiple tools

Register the public lookup and the private booking lookup together. Supply the same guest context when running the agent or serving an MCP request.

```ts
const tools = { tables, getBooking }
```

Pass `tools` to both the agent and MCP server. The caller can ask about availability without permission to read a private booking.

<a id="what-is-an-action"></a>

### Separate lookups from changes

“How many people are on my booking?” calls the lookup. “Change it to four” calls a separate [action with a preview](approval.md#define-an-action).

[Tool options and direct calls](../reference/typescript-tools.md)
