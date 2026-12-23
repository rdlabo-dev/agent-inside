# Quick Start · TypeScript

Find a table, then change a booking with the guest's approval. Both examples run locally without a model, API key or database.

```sh
npm install @agent-inside/core zod
```

The example runs on Node.js 24. It uses Zod, but you can [reuse another validator](tools.md#schemas).

## 1. Find a table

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

Four guests can choose either time. Six can only book at 20:00.

## 2. Check access with `enabled`

Save [booking.mts](../../examples/typescript/booking.mts) beside the lookup and run it in a terminal. The rest of this walkthrough shows excerpts from that file.

```sh
node booking.mts
```

The lookup uses `enabled: true` for public access. For a private booking, the app decides who can request a change. Here is the permission check on our `updateBooking` tool.

```ts
enabled: (guest: typeof context) => guest.canChange,
```

The first call asks for four guests without permission. The SDK stops before calling `preview`.

```text
Access denied | previews 0 | writes 0
```

The example then simulates granting access and repeats the same request. In your app, get `context` from the signed-in session.

```ts
context.canChange = true;
let result = await updateBooking({ guests: 4 }, { context, storage });
```

## 3. Review the change with `preview`

The preview calculates the price at $50 per guest. The private `revision` lets the service check the booking again when saving.

```ts
preview({ guests: next }) {
  previews++;
  return {
    revision: String(writes),
    summary: 'Change tonight’s booking?',
    changes: { guests: { before: guests, after: next }, total: { before: guests * price, after: next * price } },
  };
},
```

The script prints `result.summary` and `result.changes` along with the expiry and any warnings. Check the saved party size while the script waits.

```text
pending | 2 guests | writes 0
Change tonight’s booking?
2 guests ($100) to 4 guests ($200)
```

## 4. Decide in the terminal

Type `Approve` and press Enter. Run the file again and try `Reject`. Each run starts with the original booking.

| Input | Last line |
| --- | --- |
| `Approve` | `executed \| 4 guests \| writes 1` |
| `Reject` | `rejected \| 2 guests \| writes 0` |
| Anything else or EOF | `pending \| 2 guests \| writes 0` |

Inside the input loop, only an explicit choice sends a decision. It goes back to the same function with the ID of the offer you saw.

```ts
if (choice !== 'Approve' && choice !== 'Reject') break;
result = await updateBooking({
  actionId: result.actionId,
  action: choice === 'Approve' ? 'approve' : 'reject',
  context,
  storage,
});
```

This example keeps one guest’s data in memory and runs calls sequentially. Exiting discards even a pending offer. For a real app, use [scoped storage and locking](approval.md#thread-storage) and verify permissions and terms at write time.

## 5. Try a price change

[Open the reservation in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval). Choose **Approve** on the `$200` offer. The demo changes the price before the SDK checks the offer again. The tool (`booking.update`) and arguments (`{"guests":4}`) stay the same. The new `$220` total needs a fresh decision. Check the Inspector for zero writes, then choose **Approve $220** for one write or **Decline** for none. Neither decision calls a model.

## Reuse the lookup

With `tables` from step 1, a [configured model](models.md) for chat and the [MCP package](mcp.md) installed, register the same function in both places.

```ts
import { createAgent } from '@agent-inside/core'
import { createMcpServer } from '@agent-inside/mcp'

const agent = createAgent({ model, tools: { tables } })
const server = createMcpServer({ name: 'restaurant', version: '1', tools: { tables } })
```

[Tool options](tools.md) · [Run an agent](agent.md) · [Build an approval flow](approval.md) · [Serve MCP](mcp.md)
