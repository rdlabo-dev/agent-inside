# Tools (TypeScript)

A tool is an app function with a description and schemas for its inputs and outputs. Take `tables`, which checks table availability.

```ts id=tools-define-tables
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const storage = memoryStorage()

const tables = tool({
  description: 'Check table availability tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})
```

<!-- text=tools-overview -->
This guide covers the properties you pass to `tool()` and how to extend and test the resulting tool.

## Anatomy of a tool

<!-- text=tools-schema -->
TypeScript infers the argument and return types of `tables` from the schemas you pass to `tool()`. Here, `guests` is a `number` and the function returns a `Promise<string[]>`.

<!-- text=tools-definition -->
| Property | Purpose | Example in `tables` |
| --- | --- | --- |
| `description` | Tell chat models and MCP clients what the tool does | “Check table availability tonight” |
| `enabled` | Set availability with a boolean or function | `true` lets anyone check availability |
| `inputSchema` | Validate arguments before execution | Require a positive integer for `guests` |
| `outputSchema` | Validate the return value | Expect an array of time strings. An empty array `[]` is valid when no tables are available |
| `execute` | Run the operation with validated arguments | Return `19:00` and `20:00` for four guests, or just `20:00` for six |

## Extend a tool

### 1. Reuse an existing function

Suppose your booking app already uses `findTables` on its search screen. If you duplicate the rules in the tool, you have to update both places whenever opening hours or the maximum party size change.

```ts id=tools-find-tables
function findTables(guests: number) {
  if (guests > 6) {
    return []
  }
  return guests <= 4 ? ['19:00', '20:00'] : ['20:00']
}
```

Replace the availability logic in `tables` with a call to `findTables`.

```diff id=tools-reuse-function
- execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
+ execute: ({ guests }) => findTables(guests),
```

### 2. Pass app data through `context`

“Can you seat four tonight?” tells you the party size. Your app decides whether the user can check availability. Pass the party size to `tables` and supply the authenticated user's details separately through `context`.

Define a `Context` type for the signed-in user's ID and permissions. Annotate `context` explicitly so the type checker catches a missing user ID or a misspelled permission.

```ts id=tools-context
type Context = {
  userId: string
  permission: 'none' | 'readonly' | 'readwrite'
}

const context: Context = {
  userId: 'U1',
  permission: 'readonly',
}
```

### 3. Control access with `enabled`

With `enabled` set to `true`, even users with permission `none` can check availability. Supply a function that checks each user's read access.

The SDK passes the `context` from your app to the function you supply as `enabled`.

```diff id=tools-restrict-access
  const tables = tool({
    description: 'Check table availability tonight',
-   enabled: true,
+   enabled: (context: Context) =>
+     context.permission === 'readonly' || context.permission === 'readwrite',
    inputSchema: z.object({ guests: z.int().positive() }),
    outputSchema: z.array(z.string()),
    execute: ({ guests }) => findTables(guests),
  })
```

User U1 has `readonly` access, so the check returns `true`. The tool calls `findTables` and returns the available times for four.

```ts id=tools-call-with-context
const times = await tables({ guests: 4 }, { context, storage })
console.log(times) // ['19:00', '20:00']
```

With permission `none`, the check returns `false`. A direct call to `tables` raises `Error: Access denied` before `findTables` runs. An empty result `[]` means the lookup succeeded but no tables were available.

## Return only public fields

Suppose the app needs a supplier ID, but people checking a wine price only need its name and price. Keep the full record in the app. Select the allowed fields inside the read before the result reaches chat or MCP. A validator can accept extra fields and leave them in place.

Call the original function in the authorized part of the app that needs the full record. Keep private names, examples and defaults out of the public schema and description. MCP clients can read structured results even when you customize the displayed text.

### Describe ambiguous output fields

Is `price: 3200` the price of a glass or a bottle? Does it include tax? To help the model answer accurately, add a short description where the name and type leave room for doubt. Here, only `price` needs one.

<!-- text=tools-field-description -->
Use Zod's `.describe()` on `price` in `outputSchema`. The tool's `description` tells the model what it can look up.

```ts id=tools-public-fields
import { tool } from '@agent-inside/core'
import { z } from 'zod'

function findWine(id: number) {
  return { id, name: 'Riesling', price: 3200, supplierId: 'internal' }
}

const wine = tool({
  description: 'Look up a wine and its public price',
  enabled: true,
  inputSchema: z.object({ id: z.int() }),
  outputSchema: z.object({
    name: z.string(),
    price: z.int().describe('Price per bottle in JPY, including tax'),
  }),
  execute: ({ id }) => {
    const { name, price } = findWine(id)
    return { name, price }
  },
})

console.log(await wine({ id: 1 })) // { name: 'Riesling', price: 3200 }
```

The tool still returns `3200` as a number. With the definition in view, the model has enough information to answer “¥3,200 per bottle, tax included.” If the price can be per glass or per bottle, return that information with each price.

The final request can omit tool definitions once the agent reaches its tool step limit. The SDK does not copy descriptions into results automatically. In [three tests](../concepts/benchmarks.md#output-field-descriptions), repeating existing descriptions alongside the values at that point raised task success by 5.6 to 42.7 percentage points and increased total tokens by 2.3% to 6.5%.

## Test a tool

### 1. Test without a model

Call `tables` directly to test each party size without a model or API key.

```ts id=tools-test-availability
import assert from 'node:assert/strict'

assert.deepEqual(await tables({ guests: 4 }, { context, storage }), ['19:00', '20:00'])
assert.deepEqual(await tables({ guests: 6 }, { context, storage }), ['20:00'])
assert.deepEqual(await tables({ guests: 7 }, { context, storage }), [])
await assert.rejects(tables({ guests: 0 }, { context, storage }))
```

A party of seven gets an empty result because no table is large enough. A party size of zero is invalid, so the test expects an exception.

### 2. Test access control

The previous test used `readonly` access. Try the same request for four guests with full access (`readwrite`) and no access (`none`).

```ts id=tools-test-permissions
const editor: Context = { ...context, permission: 'readwrite' }
const denied: Context = { ...context, permission: 'none' }

assert.deepEqual(await tables({ guests: 4 }, { context: editor, storage }), ['19:00', '20:00'])
await assert.rejects(tables({ guests: 4 }, { context: denied, storage }), {
  name: 'Error',
  message: 'Access denied',
})
```

## Use multiple tools

Let users look up their own bookings as well as check availability. The booking lookup tool `getBooking` uses the same `Context` type as `tables`.

<!-- text=tools-ownership -->
Check read access in `enabled` and booking ownership in `execute`. Type the second parameter as `ToolContext<Context>` to access the user ID supplied by your app through `context.userId`.

```ts id=tools-get-booking
import type { ToolContext } from '@agent-inside/core'

const getBooking = tool({
  description: 'Look up the guest count and total in dollars by booking ID',
  enabled: (context: Context) =>
    context.permission === 'readonly' || context.permission === 'readwrite',
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
  execute: ({ bookingId }, { context }: ToolContext<Context>) => {
    if (context.userId !== 'U1' || bookingId !== 'B42') {
      throw new Error('Booking not found')
    }
    return { guests: 2, total: 100 }
  },
})
```

Group both functions in `tools`. Chat and MCP expose them under the names `tables` and `getBooking`.

```ts id=tools-collect-tools
const tools = { tables, getBooking }
```

<!-- text=tools-register -->
Pass `tools` to `createAgent()` or `createMcpServer()` to register both tools.

```ts id=tools-register-tools
const agent = createAgent({ model: openai('gpt-4.1'), tools })
const server = createMcpServer({ name: 'restaurant', version: '1', tools })
```

Because the tools share the same `Context` type, you can supply the authenticated user's details once per request.

<!-- text=tools-context -->
- For chat, pass `{ context, storage }` as the second argument to `agent.run()`.
- For MCP, pass `{ context }` as the second argument to `server.handle()`.

With `readonly` access, U1 sees both `tables` and `getBooking` in the MCP `tools/list` response. With `none`, neither tool appears in the list, and the chat model receives neither tool.

To exercise the full chat and approval flow, [test your agent offline](../testing.md).

## Summary

You reused `findTables`, added input and output validation, and checked access for each user. You tested all three behaviors without a model or API key.

As you add tools, each can define its own behavior and access rules. The same implementation and tests cover direct calls, chat, and MCP.
