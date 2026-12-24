# Standards

Agent Inside uses the contracts your app already implements. You can keep your validation, HTTP routes and identity provider.

## Standard Schema and JSON Schema

A validator checks a value. A model or MCP client also needs a description of the values it can send. In TypeScript, a schema can provide both.

Direct reads use [Standard Schema V1](https://standardschema.dev/). Models, structured answers and MCP also need Standard JSON Schema V1. See [schema choices](../reference/typescript-tools.md#schemas). The [ArkType example](../../test/standard.mjs) exercises HTTP without installing Zod.

## Python type hints

The SDK derives the input and output from your [function annotations](../reference/python-tools.md#schemas). The docstring tells the model what the function does. For a record, use a [TypedDict](../../test/tools.py) to describe its public fields.

## Web Standards

A TypeScript agent accepts a Fetch `Request` and returns a `Response` through `agent.handle(request)`. A Python agent plugs into an ASGI HTTP route. Both speak the [same chat protocol](../guides/http.md).

## MCP and authorization

The [MCP tools protocol](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) lets a client discover and call the operations you expose. The client runs its own loop.

For a protected resource, [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) can use your [existing issuer](../guides/authorization.md). Your app decides which records the caller may access. A token alone cannot confirm a specific change.

The official SDKs handle [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) and negotiation. Both bindings filter discovery, recheck access on calls, validate structured output and include JSON text. Invalid results become generic tool errors. Actions require durable storage and [host approval](../guides/approval.md#mcp).

## Model connections

[AI SDK V4](https://ai-sdk.dev/providers/community-providers/custom-providers) and [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) supply non-streaming model responses. Validate generated arguments locally. A truncated review cannot authorize a call. The app owns provider credentials and the connection.
