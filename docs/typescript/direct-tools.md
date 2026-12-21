# Call a tool from your app

Define each operation once. Call reads directly from your app.
You can also pass the original definitions directly to chat and MCP.

```ts
import { tool } from '@agent-inside/core';
import { type ToolContext } from '@agent-inside/core/tools';
import { z } from 'zod';

type Services = { inventory: { count(sku: string): Promise<number> } };
const inventory = tool({
  enabled: true,
  description: 'Look up current stock by SKU.',
  inputSchema: z.strictObject({ sku: z.string() }),
  outputSchema: z.number().int(),
  execute: ({ sku }, { context }: ToolContext<Services>) => context.inventory.count(sku),
});

export const tools = { inventory };

export function count(context: Services) {
  return tools.inventory({ sku: 'red' }, { context }); // Promise<number>
}
```

For the [table lookup](README.md), no services are required. Call
`await tools.tables({ guests: 4 })` with just its input.
With no input schema or required services, use `await ping()` or
`await tools.save.preview()`. Pass `{}` before any options. An explicit
schema still requires input, even when it accepts an empty object.
Each call gets a fresh empty context when omitted. TypeScript requires
`{ context }` for tools with required services, even in a mixed map.

A direct call needs only its own services. Chat and MCP need the combined context
of the tools they can dispatch. Direct calls reject invalid inputs with a
`TypeError` and return the validated read result. Both paths describe the
input before Zod transforms and validate it once per invocation. Strict model
schemas can require explicit values where MCP clients may rely on defaults.

Use the same definitions for [chat](tools.md) and [MCP](mcp.md).
Direct calls check access before validation, approval and execution.

## Preview a direct action

Use `bindTools` to give actions stable names for approvals. Set `preview: true` on the binding to require a matching hash on every direct
action call. All actions in that map must define a preview. Reads are unchanged.
Direct calls recheck `enabled` and any host `reauthorize` callback
before returning data. Pass the bound map straight to chat or MCP, keeping the same tool names.
Calling `bindTools(tools)` reuses existing entries and keeps their preview settings.
To change a setting, bind the original definitions again.

```ts
import { bindTools } from '@agent-inside/core/tools';

const tools = bindTools({ updateStock }, { preview: true });

// In the review request
const { preview, hash } = await tools.updateStock.preview(input, { context });

// In the save request, after the user reviews the change
const result = await tools.updateStock(input, { context, hash });
if (result.status === 'preview_mismatch') {
  // Fetch a fresh preview and let the user review it again.
}
```

This example assumes `approval: 'not_required'`. By default an action with a
preview still requires [host approval](confirmation.md). Pass `consumeApproval`
alongside `hash` when the host handles that decision. A mismatch detected
before approval leaves it untouched. A change during approval can require a new decision.

The unsigned hash compares the tool name, parsed input, approval requirement
and complete preview across requests. The display omits the private revision.
Keep summaries and warning order stable. Object key order does not matter.
The hash has no expiry or caller identity and proves neither consent nor a
previous call. Authorize each request and check `expectedVersion` in the write
transaction. Keep idempotency in the business service.

Without the flag, a direct call may omit the hash. A supplied hash is always
checked. Chat and MCP keep their own confirmation flows. A completed direct
action carries `output` only for a successful public projection. If projection fails or access is
withdrawn after the write, `outputOmitted: true` still means the write completed. Check an
`outcome_unknown` against business records before retrying.

### Action identity

Keep approved action inputs plain JSON after schema transforms. Use arrays for
collections and ISO strings for dates. Object key order can vary between
approval and dispatch. Array order is significant.

For direct calls that require approval, the host's `consumeApproval` callback
must atomically consume the approval for this caller, action, input and
preview once and return the business idempotency key.
