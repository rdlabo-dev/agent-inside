# Agent Inside documentation

## Quick start

Define `tables` once to answer “Can you seat four tonight?” and use it in your app, chat, and MCP.

- [Get started with TypeScript](typescript/README.md)
- [Get started with Python](python/README.md)

## Guides

- Tools — reuse existing functions and control access
  - [TypeScript](typescript/tools.md)
  - [Python](python/tools.md)
- Agents — add chat to your app
  - [TypeScript](typescript/agent.md)
  - [Python](python/agent.md)
- Storage — persist and resume conversations
  - [TypeScript](typescript/storage.md)
  - [Python](python/storage.md)
- Approval — let users review changes before saving
  - [TypeScript](typescript/approval.md)
  - [Python](python/approval.md)
- MCP authentication and authorization — identify users and check access to bookings
  - [TypeScript](typescript/authorization.md)
  - [Python](python/authorization.md)

## API reference

### Core

- Tools
  - [TypeScript](reference/typescript-tools.md)
  - [Python](reference/python-tools.md)
- Agents
  - [TypeScript](reference/typescript-agent.md)
  - [Python](reference/python-agent.md)
- Storage
  - [TypeScript](reference/typescript-storage.md)
  - [Python](reference/python-storage.md)
- Approval
  - [TypeScript](reference/typescript-approval.md)
  - [Python](reference/python-approval.md)
- Inputs and outputs
  - [TypeScript](reference/typescript-inputs.md)
  - [Python](reference/python-inputs.md)
- Models and routing
  - [TypeScript](reference/typescript-models.md)
  - [Python](reference/python-models.md)
- [Errors](reference/errors.md#when-a-turn-stops)
- [Context and limits](reference/context.md)
- [Agent plugins](reference/plugins.md)
- [Logging](reference/logging.md)

### MCP

- Create a server and register tools
  - [TypeScript](reference/typescript-mcp.md)
  - [Python](reference/python-mcp.md)
- Configure OAuth
  - [TypeScript](typescript/authorization.md#protect-the-mcp-server-with-oauth)
  - [Python](python/authorization.md#protect-the-mcp-server-with-oauth)

### HTTP

- [HTTP protocol](reference/http.md)

### Adapters

- Model providers
  - [TypeScript](reference/typescript-model-providers.md)
  - [Python](reference/python-model-providers.md)
- Storage adapters
  - [TypeScript](reference/typescript-storage-adapters.md)
  - [Python](reference/python-storage-adapters.md)

### SDK reference

- [TypeScript](reference/typescript.md)
- [Python](reference/python.md)

## Examples

- [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
- Bookings
  - [TypeScript](../examples/typescript/booking.mts)
  - [Python](../examples/python/booking.py)
- MCP server and client
  - [TypeScript](examples/typescript-mcp.md)
  - [Python](examples/python-mcp.md)
- [Chat from a browser](examples/http.md)
- Storage
  - SQLite
    - [TypeScript](examples/typescript-storage.md)
    - [Python](examples/python-storage.md)
  - [Redis and Valkey](../examples/storage/README.md#redis-and-valkey)
  - [Cloudflare Durable Objects](../examples/storage/README.md#cloudflare-durable-objects)
- [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Concepts

- [Why I built Agent Inside](concepts/motivation.md)
- [One tool, three ways to use it](concepts/tools.md)
- [The agent harness](concepts/agent-loop.md)
- [Standards](concepts/standards.md)
- [Benchmarks](concepts/benchmarks.md)

## Migration guides

- [Migrate saved threads](migration.md)
- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)

## Support

- TypeScript
  - The SDK ships as ES modules (ESM).
  - Running an agent requires WebAssembly.
- Python
  - Standard CPython 3.12 or later
  - Prebuilt wheels
    - Linux with glibc 2.17 or later (x86-64 or arm64)
    - macOS 11 or later (arm64)
    - Windows (x86-64)
