# Use a custom request and propose screen actions

Show a suggested edit before saving it. Use the current user’s visible
controls to constrain the proposal. For a stock card, [restrict the lookup
to the authorized shop](#restrict-a-screen-to-the-current-shop).

## Custom requests

For a different body, enforce your size limit and parse JSON in the HTTP handler.
Validate it once with your application's input schema. For example, with Zod,
use `const input = await schema.safeParseAsync(body)`. Return HTTP 400 for
invalid input. Pass `input.data.message` to `run` and forward the request signal.
Derive access and available controls from trusted application state.

## Optional controls

Use the [server model](http.md#connect-the-model) and `tools` from `first.mjs`.
Register this Fetch handler behind your authentication middleware.

Copy [screen-step.mjs](../../examples/typescript/screen-step.mjs) beside `first.mjs`. Supply visible controls to the model
and use that same list to validate its proposal.

```ts
import { createAgent } from '@agent-inside/core';
import { screenStep } from './screen-step.mjs';
import { tools } from './first.mjs';

const agent = createAgent({ model, tools });

export async function chat(request: Request) {
  const controls = [{ id: 1, kind: 'open', label: 'Reservation' }] as const;
  const turn = await agent.run(request, {
    ephemeral: { controls: [...controls] },
    output: screenStep(controls),
  });
  if (turn.finishReason !== 'completed') return turn.toResponse();
  return turn.toResponse({ serialize: value => value });
}
```

The proposal can edit visible input fields or name one action. With no
controls, only empty fields and a null action are valid. The application
displays the proposal and rechecks access and values on submission.

## Structured replies in the restaurant app

Use [typed output](structured.md) for a reservation card. Keep the reservation
write behind the application's usual approval and validation checks.

Load the selected record after checking access. Pass only public fields
in `ephemeral`. Keep private services in `context`. Handle interruptions
before returning a card over [HTTP](http.md).

## Restrict a screen to the current shop

Give a tool an optional `title` for people. Use `event.title ?? event.name` on
`tool.started` and `tool.completed`. Show `interrupt.title` when present above
the approval summary, changes and warnings. Keep using the map key for
calls. MCP clients receive the same title in `tools/list`.

Pass trusted services in `context` on each run. A screen can use portable reads when it needs a custom request schema, a typed reply or per-request authorization. The server supplies a trusted shop after authentication.

```ts
import { createAgent } from '@agent-inside/core';
import { tool } from '@agent-inside/core';
import { type ToolContext } from '@agent-inside/core/tools';
import { workersProvider, type WorkersProviderBinding } from '@agent-inside/core/cloudflare';
import { z } from 'zod';

type Shop = { name: string; canReadInventory: boolean; count(item: string): Promise<number> };
const stock = tool({
  enabled: (context: Shop) => context.canReadInventory,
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

Each lookup runs without saving a conversation. The authenticated shop service owns the lookup. Only register it when the
current shop is the intended target. If the request can name another shop,
use the application's existing target check before returning stock.

The screen uses the validated `{ stock: 12 }` as evidence for a reviewed
answer. The same tool returns the record directly over MCP. Pass fresh
context to `handle` on every turn. See [custom requests](screen.md#custom-requests).
