# Agent Inside documentation

## Quick Start

[TypeScript](typescript/README.md) · [Python](python/README.md)

Find a table for four, then use the same lookup in chat and over MCP. The first call needs no API key.

<a id="go-deeper"></a>
<a id="guides-by-language"></a>
<a id="sdk-guides"></a>
<a id="typescript"></a>
<a id="python"></a>

<a id="models-and-structured-output"></a>

## Guides

| What you want to do | TypeScript | Python |
| --- | --- | --- |
| Use an existing function and control access | [TypeScript](typescript/tools.md) | [Python](python/tools.md) |
| Continue a conversation | [TypeScript](typescript/storage.md) | [Python](python/storage.md) |
| Ask for approval before saving a change | [TypeScript](typescript/approval.md) | [Python](python/approval.md) |
| Connect an MCP client | [TypeScript](typescript/mcp.md) | [Python](python/mcp.md) |
| Choose a model and reviewer | [TypeScript](typescript/models.md) | [Python](python/models.md) |
| Attach files and get a typed reply | [TypeScript](typescript/inputs.md) | [Python](python/inputs.md) |

<a id="shared-guides"></a>
<a id="http"></a>
<a id="http-and-mcp"></a>
<a id="mcp-and-authorization"></a>
<a id="approval-and-recovery"></a>

### In production

- [Add chat to an HTTP route](guides/http.md)
- [Pass trusted context and manage history](guides/context.md)
- [Protect an MCP server](guides/authorization.md)
- [Check permissions and approved terms](guides/approval.md)
- [Recover a lost reply](guides/recovery.md)

## Examples

- [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
- [Booking in TypeScript](../examples/typescript/booking.mts)
- [Booking in Python](../examples/python/booking.py)
- [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Concepts

- [Motivation](concepts/motivation.md)
- [One tool, three ways](concepts/tools.md)
- [Agent harness](concepts/agent-loop.md)
- [Standards](concepts/standards.md)
- [Benchmarks](concepts/benchmarks.md)

<a id="api"></a>
<a id="sdk-reference"></a>

## API Reference

| Topic | TypeScript | Python |
| --- | --- | --- |
| Agent | [TypeScript](typescript/agent.md) | [Python](python/agent.md) |
| Tools | [TypeScript](reference/typescript-tools.md) | [Python](reference/python-tools.md) |
| Storage | [TypeScript](reference/typescript-storage.md) | [Python](reference/python-storage.md) |
| Approval | [TypeScript](reference/typescript-approval.md) | [Python](reference/python-approval.md) |
| Files and typed replies | [TypeScript](reference/typescript-inputs.md) | [Python](reference/python-inputs.md) |
| Models | [TypeScript](reference/typescript-models.md) | [Python](reference/python-models.md) |
| MCP | [TypeScript](reference/typescript-mcp.md) | [Python](reference/python-mcp.md) |

[TypeScript exports](reference/typescript.md) · [Python exports](reference/python.md) · [HTTP protocol](reference/http.md)

## Runtime support

- **TypeScript** examples are tested with Node.js 24.
- **Python** wheels support standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

<a id="upgrade-to-03"></a>

## Migration

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)
