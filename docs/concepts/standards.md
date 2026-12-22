# Standards

Your application may already have validators, HTTP handlers and a way to sign users in. Here’s where those fit.

## Standard Schema and JSON Schema

A validator checks a value. A model or MCP client also needs a description of the values it can send. In TypeScript, a schema can provide both.

For example, either entry can serve as the input schema for a party size.

```ts
import { type } from 'arktype'
import { z } from 'zod'

const zodInput = z.object({ guests: z.int().positive() })
const arkInput = type({ guests: 'number.integer > 0' })
```

Direct reads use [Standard Schema V1](https://standardschema.dev/). Models, structured answers and MCP also need Standard JSON Schema V1. The [ArkType example](../../test/standard.mjs) exercises HTTP without installing Zod.

## Python type hints

```python
@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    return venue.find_tables(guests)
```

The SDK derives the input and output from the annotations. The docstring tells the model what the function does. For a record, use a [TypedDict](../../test/tools.py) to describe its public fields.

## Web Standards

A TypeScript agent accepts a Fetch `Request` and returns a `Response` through `agent.handle(request)`. A Python agent plugs into an ASGI HTTP route. Both speak the [same chat protocol](../guides/http.md).

## MCP and authorization

The [MCP tools protocol](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) lets a client discover and call the operations you expose. The client runs its own loop.

For a protected resource, [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) can use your [existing issuer](../guides/authorization.md). Your app decides which records the caller may access. A token alone cannot confirm a specific change.
