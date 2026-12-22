# Standards

A tool needs to validate values locally. A model or MCP client also needs a description of the values it can send. These are separate requirements.

## Schemas

TypeScript accepts [Standard Schema V1](https://standardschema.dev/) for direct calls. Model tools, structured replies and MCP also require Standard JSON Schema V1. Python derives the contract from annotations. See [schema details](../guides/context.md#schemas).

## HTTP and MCP

The [HTTP handler](../guides/http.md) accepts Fetch requests in TypeScript and ASGI calls in Python. It serves the app's chat protocol.

An [MCP server](../core.md#mcp-server) exposes [tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) to external clients. [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) covers access to protected resources. Your app checks the caller's permission for each operation and collects [approval](approval.md) for the specific change.
