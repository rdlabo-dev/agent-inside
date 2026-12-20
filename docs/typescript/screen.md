# Use a custom request and propose screen actions

## Register a catalog once

Reuse the same tools for [chat and MCP](#restrict-a-screen-to-the-current-shop).
The [inventory example](../../examples/typescript/screen.mjs) accepts a JSON POST
with `{"message":"How many red bottles?"}`. Authenticate the caller and pass
the authorized shop service as `context` on each call.

## Custom requests

For a different body, enforce your size limit and parse JSON in the HTTP handler.
Validate it once with your application's input schema. For example, with Zod,
use `const input = await schema.safeParseAsync(body)`. Return HTTP 400 for
invalid input. Pass `input.data.message` to `run` and forward the request signal.
Derive access and available controls from trusted application state.

## Optional controls

Inside your request handler, use the AI SDK model from the [first conversation](README.md).

Use the [example schema](../../examples/typescript/screen-step.mjs) with `zod@^4.5.4`. Supply visible controls to the model
and use that same list to validate its proposal.

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';
import { screenStep } from './screen-step.mjs';

const agent = createAgent({ model, tools });
const controls = [{ id: 1, kind: 'open', label: 'Reservation' }] as const;
const turn = await agent.run(request, {
  context: session.shop,
  ephemeral: { controls: [...controls] },
  output: screenStep(controls),
});
if (turn.finishReason !== 'completed') return turn.toResponse();
return turn.toResponse({ serialize: value => value });
```

The proposal can edit visible input fields or name one action. With no
controls, only empty fields and a null action are valid. The application
displays the proposal and rechecks access and values on submission.

## Structured replies in the restaurant app

Use [typed output](structured.md) for a reservation card. Keep the reservation
write behind the application's usual approval and validation checks.

## Using a custom HTTP transport

Use the [HTTP guide](http.md) for JSON and streaming responses. Handle
non-completed turns before serializing a card.

## Ground an answer in the selected record

Load the selected record after checking access. Pass only the fields the
model may see in `ephemeral`. Keep private services in `context`. If a tool
must be scoped to that record, bind the authorized service to it in the host.

## Restrict a screen to the current shop

Give a tool an optional `title` for people. Use `event.title ?? event.name` on
`tool.started` and `tool.completed`. Show `interrupt.title` when present above
the approval summary, changes and warnings. Keep using the map key for
calls. MCP clients receive the same title in `tools/list`.

Pass trusted services in `context` on each run. A screen can use portable reads when it needs a custom request schema, a typed reply or per-request authorization. The server supplies a trusted shop after authentication.

```ts
import { createAgent } from '@agent-inside/core';
import { tool, ToolKind, type ToolContext } from '@agent-inside/core';
import { workersProvider, type WorkersProviderBinding } from '@agent-inside/core/cloudflare';
import { z } from 'zod';

type Shop = { name: string; canReadInventory: boolean; count(item: string): Promise<number> };
const stock = tool({
  enabled: (context: Shop) => context.canReadInventory,
  kind: ToolKind.Read,
  title: 'Check stock',
  description: 'Count an item at the selected shop.',
  inputSchema: z.strictObject({ item: z.string().trim().min(1) }),
  outputSchema: z.object({ stock: z.number().int() }),
  async execute({ item }, { context }: ToolContext<Shop>) {
    return { stock: await context.count(item) };
  },
});

// Resolve access from the trusted request context on every turn.
type CurrentAccess = () => Promise<{ shop: Shop } | null>;

export function inventory(ai: WorkersProviderBinding, gateway: string, currentAccess: CurrentAccess) {
  const agent = createAgent({
    model: workersProvider(ai, gateway, { models: 'gpt-6-luna' }),
    tools: { stock },
  });
  return async (request: Request) => {
    const access = await currentAccess();
    if (!access) return new Response('Forbidden', { status: 403 });
    return agent.handle(request, { context: access.shop });
  };
}
```

The authenticated shop service owns the lookup. Only register it when the
current shop is the intended target. If the request can name another shop,
use the application's existing target check before returning stock.

The screen uses the validated `{ stock: 12 }` as evidence for a reviewed
answer. The same tool returns the record directly over MCP. Pass fresh
context to `handle` on every turn. See [custom requests](screen.md#custom-requests).
