# Quick Start · TypeScript

Use Agent Inside 0.6.0 to find a table, control access and approve a booking change. No API key required.

## 1. Find a table

```sh
npm install @agent-inside/core@0.6.0 zod
```

The example runs on Node.js 24. It uses Zod, but you can [reuse another validator](tools.md#schemas).

Save this as `lookup.mjs` and run `node lookup.mjs`.

<!-- quickstart js -->

```js
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})
const times = await tables({ guests: 4 })
console.log(times.join(', ')) // 19:00, 20:00
console.log((await tables({ guests: 6 })).join(', ')) // 20:00
```

You just called a **tool** like an ordinary function. Four guests have two options. Six can only book at 20:00.

## 2. Control access with `enabled`

Change `enabled: true` to `enabled: false` and run the file again. You’ll get `Error: Access denied` before the lookup runs.

To allow signed-in guests, replace the `enabled` line.

```js
enabled: user => user.signedIn,
```

Keep the tool definition and replace everything from `const times` onward. Here `context` stands in for the signed-in session your app supplies.

```js
const context = { signedIn: true }
const times = await tables({ guests: 4 }, { context })
console.log(times.join(', ')) // 19:00, 20:00
```

Change `signedIn: true` to `signedIn: false`. The same request for four guests is denied.

## 3. Preview a change

> Change my 19:00 booking from two guests to four.

Our restaurant has a second tool, `updateBooking`. Its `preview` calculates what would change before the app saves anything.

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

[Open this offer in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval). The status is `pending` and **Writes** is 0.

Here’s the equivalent call in an app. These excerpts use the [booking example](approval.md). The app supplies the guest’s `context` and scoped `storage` to remember the offer.

```js
let result = await updateBooking({ guests: 4 }, { context, storage })
```

## 4. Approve the offer

Choose **Approve** in Playground. The demo raises the total to $220 just before the SDK checks the offer again.

The tool and its arguments are unchanged. The guest approved $200, so the new price needs a fresh decision. **Writes** is still 0.

In your app, show `result.summary` and `result.changes` for the pending offer, including any warnings and the expiry. Only after the guest chooses **Approve**, send the displayed offer’s ID to the same function.

```js
result = await updateBooking({
  actionId: result.actionId,
  action: 'approve',
  context,
  storage,
})
```

If `result.status` is `pending` again, show the new offer and wait for another choice. Use its new `actionId` for that decision. Send `reject` if the guest declines.

In Playground, choose **Approve $220** to see one write or **Decline** to keep the original booking.

## 5. Reuse the lookup (optional)

With the public `tables` from step 1, a [configured chat model](agent.md) and the [MCP adapter](mcp.md), both registrations use the same function.

```js
import { createAgent } from '@agent-inside/core'
import { createMcpServer } from '@agent-inside/mcp'

const agent = createAgent({ model, tools: { tables } })
const server = createMcpServer({ name: 'restaurant', version: '1', tools: { tables } })
```

[Tool options](tools.md) · [Approval and storage](approval.md) · [Chat](agent.md) · [MCP](mcp.md)
