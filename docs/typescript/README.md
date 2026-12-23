# Quick Start · TypeScript

> Can we get a table for four tonight?

The restaurant app already has a function for finding tables. Wrap it with `tool()` and you can call it directly or share it with chat and MCP.

```ts
await tables({ guests: 4 })  // ['19:00', '20:00']
```

Two times are available. The guest already has a booking at 19:00.

> Change my 19:00 booking from two guests to four.

## Who can make the change?

`enabled` decides who can use each tool. Anyone can look up times. For a change, the app checks the signed-in guest’s permission.

| Tool | Access rule |
| --- | --- |
| Find a table | `enabled: true` |
| Change a booking | `enabled: guest => guest.canChange` |

If the check fails, the SDK skips both the preview and the write.

## What will change?

The booking tool’s `preview` calculates what the guest would pay at $50 per person.

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

The result is `pending`. The booking still has two guests. The guest can approve the offer or reject it.

## What if the price changes?

[Try it in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval) without an API key. Choose **Approve** on the $200 offer. The demo changes the price to $220 just before the SDK checks the offer again.

**Approval applies to the offer the guest saw.** The tool and its input (four guests) stayed the same. The price changed, so the SDK asks again before writing. Choose **Approve $220** to save the change or **Decline** to keep the original booking.

<details>
<summary>Run the table lookup locally</summary>

```sh
npm install @agent-inside/core zod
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

</details>

[Define a tool](tools.md) · [Implement approval](approval.md) · [Add chat](agent.md) · [Serve MCP](mcp.md)
