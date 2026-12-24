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
import assert from 'node:assert/strict'

const storage = memoryStorage()
assert.deepEqual(await tables({ guests: 4 }, { storage }), ['19:00', '20:00'])
assert.deepEqual(await tables({ guests: 6 }, { storage }), ['20:00'])
assert.deepEqual(await tables({ guests: 7 }, { storage }), [])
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

A guest without permission can still check availability. The private lookup is hidden from chat and MCP and fails on direct calls.

```ts
const denied = { ...context, canView: false }
await assert.rejects(getBooking({ bookingId: 'B42' }, { context: denied, storage }), /Access denied/)
```

In your app, derive permissions from the authenticated request. Check ownership in the booking service on every lookup.

## Use multiple tools

Register both tools with your [chat model](agent.md#create-a-chat) and MCP server. MCP requires an explicit `enabled` rule for each tool. Resolve the guest from the authenticated request on every call.

```ts
import { createAgent } from '@agent-inside/core'
import { createMcpServer } from '@agent-inside/mcp'

const tools = { tables, getBooking }
const agent = createAgent({ model, tools })
const server = createMcpServer({ name: 'restaurant', version: '1', tools })

// In your chat handler
const reply = await agent.run('How many guests on booking B42?', { context, storage })

// In your MCP handler
const response = await server.handle(request, { context })
```

Test with two accounts. Both should see `tables` in `tools/list`. Only the authorized guest should see the booking lookup. Also try a booking belonging to another guest and verify that your service refuses it.

<a id="what-is-an-action"></a>

### Separate lookups from changes

“How many people are on my booking?” calls the lookup. “Change it to four” calls a separate [action with a preview](approval.md#define-an-action).

[Tool options and direct calls](../reference/typescript-tools.md)
