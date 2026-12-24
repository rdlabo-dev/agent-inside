# Agent Inside documentation

<a id="guides-by-language"></a>
<a id="sdk-guides"></a>
<a id="api"></a>
<a id="typescript"></a>
<a id="python"></a>
<a id="models-and-structured-output"></a>

## Start with your app

| Goal | What your app supplies | TypeScript | Python |
| --- | --- | --- | --- |
| Quote a booking directly, in chat or over MCP | No API key for the direct call | [Quick Start](typescript/README.md) | [Quick Start](python/README.md) |
| Choose where to store conversations | An in-memory, shared or durable store | [Storage](typescript/storage.md) | [Storage](python/storage.md) |
| Define and call a tool | Your function, schemas and access check | [Tool](typescript/tools.md) | [Tool](python/tools.md) |
| Ask a question | A model and the tools it can use | [Agent](typescript/agent.md) | [Agent](python/agent.md) |
| Connect a provider | A model ID and server-side credentials | [Models](typescript/models.md) | [Models](python/models.md) |
| Attach files or request a typed reply | Files or an output schema for this turn | [Inputs and outputs](typescript/inputs.md) | [Inputs and outputs](python/inputs.md) |
| Continue or reopen a conversation | The saved thread ID and its storage | [Agent](typescript/agent.md#continue-a-conversation) | [Agent](python/agent.md#continue-a-conversation) |
| Confirm a change | A preview, a write, scoped storage and the guest’s choice | [Approval](typescript/approval.md) | [Approval](python/approval.md) |
| Expose tools over MCP | The authenticated caller and permitted tools | [MCP](typescript/mcp.md) | [MCP](python/mcp.md) |

Pass private services and permissions through [context](guides/context.md). For a lost reply after a write, [check the saved operation](guides/recovery.md) before retrying.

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

- [TypeScript](reference/typescript.md)
- [Python](reference/python.md)

<a id="upgrade-to-03"></a>

## Migration

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)
