# Standards

Agent Inside builds on standards your app may already support. You can keep your input validation, HTTP routes, and identity provider.

## Standard Schema and JSON Schema

A validator checks values. Models and MCP clients also need a description of the values they can send. In TypeScript, one schema can serve both purposes.

A validator that supports [Standard Schema V1](https://standardschema.dev/) lets you reuse your app's input validation in a tool. If it also supports Standard JSON Schema V1, the SDK can generate a description for models and MCP clients from the same definition. See [choosing a schema](../reference/typescript-tools.md#schemas).

## Python type hints

The SDK derives inputs and outputs from [function annotations](../reference/python-tools.md#schemas). Use the docstring to tell the model what the function does and a [TypedDict](../../test/tools.py) to define which fields a record exposes.

## Web standards

In TypeScript, `agent.handle(request)` accepts a Fetch `Request` and returns a `Response`. In Python, you can mount the agent on an ASGI HTTP route. Both use the [same chat protocol](../examples/http.md).

## MCP and authorization

The [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) lets clients discover and call the operations you expose. The client controls the sequence of calls.

You can use your [existing token issuer](../README.md#mcp) for [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) on protected resources. The app decides which records the caller can access. A token alone cannot authorize a specific change.

The official SDK handles [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) and protocol negotiation. Your app can expose existing tools to MCP clients without implementing the transport.

## Connecting to models

Endpoints that support the [AI SDK provider specification](https://ai-sdk.dev/providers/community-providers/custom-providers) or [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) let you switch models while keeping the same tool definitions and booking service logic.
