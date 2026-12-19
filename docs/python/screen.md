# Show a result or draft in your app

A stock card needs the SKU and the count. An edit form needs proposed
values before the user saves anything. In both cases, select the public
fields on the server.

```python
from typing import TypedDict

class Card(TypedDict):
    sku: str
    available: int

async def chat(request):
    return await agent.handle(
        request, context=request.state.shop, output=Card,
        serialize=lambda card: {"card": card},
        serialize_proposal=lambda draft: {"count": draft["args"]["count"]},
    )
```

Read `data.card` or `data.proposal` from the JSON body or terminal SSE reply.
Use a schema client for this route. The default text client expects a text reply.
For the [inventory example](../../examples/python/screen.py), the client can accept either shape.

```ts
import { createAgentClient } from '@agent-inside/core/client';
import { z } from 'zod';

const replySchema = z.union([
  z.object({ card: z.object({ sku: z.string(), available: z.number() }) }),
  z.object({ proposal: z.object({ count: z.number() }) }),
]);
const client = createAgentClient({ endpoint: '/chat', replySchema });
```

This example assumes a single count proposal. A [proposal](tools.md#draft-a-change)
prefills the form. Saving it still requires the application's normal checks.
For a custom request, parse the body in your framework and call `agent.run`
with the validated question and trusted context.

Run `python -I examples/python/screen.py` to check the [JSON and SSE example](../../examples/python/screen.py)
without an API key.
