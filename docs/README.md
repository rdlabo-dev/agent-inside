# Agent Inside documentation

<a id="guides-by-language"></a>
<a id="sdk-guides"></a>
<a id="api"></a>
<a id="typescript"></a>
<a id="python"></a>
<a id="models-and-structured-output"></a>

## Quick Start

[TypeScript](typescript/README.md) · [Python](python/README.md)

Find a table for four, then use the same lookup in chat and over MCP. The first call needs no API key.

## Go deeper

| What you want to do | TypeScript | Python |
| --- | --- | --- |
| Wrap an existing function | [TypeScript](typescript/tools.md) | [Python](python/tools.md) |
| Restrict access to a booking | [TypeScript](typescript/tools.md#check-access-with-enabled-and-context) | [Python](python/tools.md#check-access-with-enabled-and-context) |
| Ask “What about six?” in the same conversation | [TypeScript](typescript/storage.md) | [Python](python/storage.md) |
| Change a booking with approval | [TypeScript](typescript/approval.md) | [Python](python/approval.md) |
| Attach a photo and a menu | [TypeScript](typescript/inputs.md#files) | [Python](python/inputs.md#files) |
| Get a typed reply | [TypeScript](typescript/inputs.md#output) | [Python](python/inputs.md#output) |
| Switch models | [TypeScript](typescript/models.md) | [Python](python/models.md) |
| Review tool calls with a second model | [TypeScript](typescript/models.md#choose-a-reviewer) | [Python](python/models.md#choose-a-reviewer) |
| Connect an MCP client | [TypeScript](typescript/mcp.md) | [Python](python/mcp.md) |
| Add chat to an HTTP route | [TypeScript](guides/http.md#typescript) | [Python](guides/http.md#python) |

## Concepts

- [Motivation](concepts/motivation.md)
- [One tool, three ways](concepts/tools.md)
- [Agent harness](concepts/agent-loop.md)
- [Standards](concepts/standards.md)
- [Benchmarks](concepts/benchmarks.md)

<a id="shared-guides"></a>

## Guides

- [Context and history](guides/context.md)
  - [Paging](guides/context.md#paging)
  - [Observing calls](guides/context.md#observing-calls)
- <a id="approval-and-recovery"></a>[Approval](guides/approval.md)
- [Recovery](guides/recovery.md)
- <a id="http"></a><a id="http-and-mcp"></a><a id="mcp-and-authorization"></a>[Chat over HTTP](guides/http.md)
- [MCP authorization](guides/authorization.md)

## Examples

- [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
- [Booking in TypeScript](../examples/typescript/booking.mts)
- [Booking in Python](../examples/python/booking.py)
- [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Runtime support

- **TypeScript** examples are tested with Node.js 24.
- **Python** wheels support standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

<a id="sdk-reference"></a>

## API Reference

| Topic | TypeScript | Python |
| --- | --- | --- |
| Agent | [TypeScript](typescript/agent.md) | [Python](python/agent.md) |
| Tools | [TypeScript](reference/typescript-tools.md) | [Python](reference/python-tools.md) |
| Storage | [TypeScript](reference/typescript-storage.md) | [Python](reference/python-storage.md) |
| Approval | [TypeScript](reference/typescript-approval.md) | [Python](reference/python-approval.md) |
| Inputs | [TypeScript](reference/typescript-inputs.md) | [Python](reference/python-inputs.md) |
| Models | [TypeScript](reference/typescript-models.md) | [Python](reference/python-models.md) |
| MCP | [TypeScript](reference/typescript-mcp.md) | [Python](reference/python-mcp.md) |

[TypeScript exports](reference/typescript.md) · [Python exports](reference/python.md) · [HTTP protocol](reference/http.md)

<a id="upgrade-to-03"></a>

## Migration

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)
