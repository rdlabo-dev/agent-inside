# One Tool, Three Ways

Suppose your reservation service already knows when a table is available. It accounts for opening hours, party size and existing bookings.

```ts
await venue.findTables(4)
```

What does a model need to know about that code? The operation, the arguments it can supply and the result it can expect. The rules for seating four guests belong in `venue.findTables`.

## Give the operation a name

Here’s the tool for a public lookup in TypeScript. The service still answers the question.

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => venue.findTables(guests),
})

await tables({ guests: 4 })
```

In Python, the function name, docstring and annotations describe the same operation.

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return venue.find_tables(guests)

tables(4)
```

## Who supplies the arguments?

```mermaid
flowchart TD
    UI["App code"] -->|Direct call| T["tables"]
    Chat["Chat model"] -->|Proposed call| H["Agent harness"]
    H -->|Reviewed call| T
    Client["MCP client"] -->|Tool call| S["MCP server"]
    S --> T
    T --> V["Reservation service"]
```

| Caller | Who supplies `guests`? | When does the lookup run? |
| --- | --- | --- |
| App | Your code passes the party size from a form. | When your code calls `tables`. |
| In-app chat | The model infers `4` from “A table for four?” | When the [harness](agent-loop.md) accepts the proposed call. |
| MCP | The client sends `{"guests": 4}`. | When the server receives an authorized tool call. |

## What stays in your app?

Change the seating rules once in the service. All three callers get the new availability.

For a private booking, your app identifies the caller and supplies a service scoped to that booking. The tool controls which fields it returns. Your app still mounts and [protects the MCP endpoint](../guides/authorization.md).

[Tool API for TypeScript](../typescript/README.md) · [Tool API for Python](../python/README.md)
