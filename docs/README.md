# Agent Inside documentation

## Quick Start

Find a table for four in your app, in chat and over MCP.

[TypeScript](typescript/README.md) · [Python](python/README.md) · [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant)

<a id="go-deeper"></a>
<a id="guides-by-language"></a>
<a id="sdk-guides"></a>
<a id="typescript"></a>
<a id="python"></a>
<a id="shared-guides"></a>
<a id="models-and-structured-output"></a>
<a id="approval-and-recovery"></a>

## Guides

| Guide | TypeScript | Python |
| --- | --- | --- |
| Tools · Reuse functions and control access | [TypeScript](typescript/tools.md) | [Python](python/tools.md) |
| Agent · Add chat to your app | [TypeScript](typescript/agent.md) | [Python](python/agent.md) |
| Storage · Continue conversations and store them in your database | [TypeScript](typescript/storage.md) | [Python](python/storage.md) |
| Approval · Review changes before saving | [TypeScript](typescript/approval.md) | [Python](python/approval.md) |

<a id="api"></a>

## API Reference

### Core

| Topic | TypeScript | Python |
| --- | --- | --- |
| Tools | [TypeScript](reference/typescript-tools.md) | [Python](reference/python-tools.md) |
| Agent | [TypeScript](reference/typescript-agent.md) | [Python](reference/python-agent.md) |
| Storage | [TypeScript](reference/typescript-storage.md) | [Python](reference/python-storage.md) |
| Approval | [TypeScript](reference/typescript-approval.md) | [Python](reference/python-approval.md) |
| Inputs and outputs | [TypeScript](reference/typescript-inputs.md) | [Python](reference/python-inputs.md) |
| Models and reviewers | [TypeScript](reference/typescript-models.md) | [Python](reference/python-models.md) |

[Errors](guides/recovery.md#stopped-turns) · [Context and limits](guides/context.md) · [Logging](guides/context.md#observing-calls)

<a id="http-and-mcp"></a>
<a id="mcp-and-authorization"></a>

### MCP

- Server and tool registration · [TypeScript](reference/typescript-mcp.md) · [Python](reference/python-mcp.md)
- [Authorization](guides/authorization.md#oauth) · [Host configuration](guides/authorization.md#host-responsibilities)

### HTTP

[Requests](reference/http.md#requests) · [Responses](reference/http.md#responses) · [Streaming](reference/http.md#streaming) · [Status codes](reference/http.md#http-status-codes) · [Limits](reference/http.md#limits)

### Adapters

| Adapter | TypeScript | Python |
| --- | --- | --- |
| Model providers | [TypeScript](reference/typescript-models.md#swap-the-connection) | [Python](reference/python-models.md#swap-the-connection) |
| Storage adapters | [TypeScript](reference/typescript-storage.md#built-in-adapters) | [Python](reference/python-storage.md#built-in-adapters) |

### SDK Reference

[TypeScript](reference/typescript.md) · [Python](reference/python.md)

#### Runtime support

- **TypeScript** examples are tested with Node.js 24.
- **Python** wheels support standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

## Examples

- [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
- Booking · [TypeScript](../examples/typescript/booking.mts) · [Python](../examples/python/booking.py)
- MCP server and client · [TypeScript](examples/typescript-mcp.md) · [Python](examples/python-mcp.md) · [OAuth](guides/authorization.md)
- Storage · [SQLite](../examples/storage/README.md#your-own-repository) · [Redis and Valkey](../examples/storage/README.md#redis-and-valkey) · [Cloudflare Durable Objects](../examples/storage/README.md#cloudflare-durable-objects)
- [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Concepts

- [Motivation](concepts/motivation.md)
- [One tool, three ways](concepts/tools.md)
- [Agent harness](concepts/agent-loop.md)
- [Standards](concepts/standards.md)
- [Benchmarks](concepts/benchmarks.md)

<a id="upgrade-to-03"></a>

## Migration

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)
