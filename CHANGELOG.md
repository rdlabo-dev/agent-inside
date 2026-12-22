# Changelog

## Unreleased

Define a change once and use it from a form, chat or MCP. Direct calls run
without a model or storage. To show a preview before saving, use the same
endpoint for both steps and return the hash with the confirmed input.
Your app still owns authorization and consent. [Direct actions](https://github.com/rdlabo-dev/agent-inside/pull/446)

### Before upgrading

- Give every action a stable, unique `id`. Resolve pending approvals and
  uncertain writes on the original deployment before switching traffic.
  A saved action without its original tool ID returns `thread_conflict`.
  [Recovery guide](docs/guides/recovery.md#switch-traffic-safely)
- Direct calls now check availability and validate inputs and outputs.
  Check schema transforms and defaults. Python actions reserve `preview`
  and `hash` for direct calls. Follow the migration guide for
  [TypeScript](docs/typescript/migration.md) or [Python](docs/python/migration.md).

### SDK improvements

- Use Standard Schema tools over HTTP and SSE without installing Zod in
  TypeScript. [Schema support](https://github.com/rdlabo-dev/agent-inside/pull/429)
- Serve approval and recovery endpoints without a chat model in both SDKs.
  Python now ships type information and accepts attachment filenames.
  [SDK changes](https://github.com/rdlabo-dev/agent-inside/pull/454)
- Both SDKs share HTTP capability checks and Decisions validation.
  Malformed reviewer replies stop execution. [Runtime changes](https://github.com/rdlabo-dev/agent-inside/pull/457)

## 0.3.0

Define a lookup once and call it from your app, chat or MCP. A guest can
ask what four seats cost without changing the booking. When they request a
change, show the exact terms for approval. If the reply gets lost, check
the service receipt before offering another change.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [Run a lookup in TypeScript or Python](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/README.md)

### Upgrading from 0.2.0

**Breaking API and storage changes.** Stop new writes on the old deployment.
Resolve pending approvals and uncertain writes there. Start new threads in a
separate storage namespace. Do not replay old approvals or share snapshots
between versions. Follow the [migration guide](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/README.md#guides-by-language)
before switching traffic.

- TypeScript now ships core, MCP and auth. Replace the NestJS and OpenTelemetry
  integrations with host routes and progress callbacks. Upgrade the npm
  packages you use together.
- Python uses typed tools and the same Rust turn engine. Install the MCP extra
  only for MCP. Check the [supported Python platforms](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/python/README.md).
- The host supplies identity, business permissions, durable storage and receipts.
  Use an existing OAuth issuer or authenticated app context for MCP.

### What to try

- [Connect a model](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/README.md#models-and-structured-output) for generation and review. Send files and request a typed reply.
- [Draft a change](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/README.md#guides-by-language) in an existing form. Review the edited values without another model call.
- [Expose selected tools over MCP](https://github.com/rdlabo-dev/agent-inside/blob/v0.3.0/docs/README.md#mcp-and-authorization) and collect approval in your app.

[Compare changes](https://github.com/rdlabo-dev/agent-inside/compare/v0.2.0...v0.3.0)

## 0.2.0

### Ask before committing

Register an action once in a permission catalog. Give its preview a separate read grant to let people explore a change in chat or MCP. When both operations are available, the descriptions explain how to request the change directly. [Preview and recovery](https://github.com/rdlabo-dev/agent-inside/pull/223) · [Catalog registration](https://github.com/rdlabo-dev/agent-inside/pull/224)

### Breaking changes

- Define local tools with Core `tool({ kind, ... })` for chat, structured plans and MCP. Direct AI SDK tool registration and the old definition helpers are removed. Catalog entries require every listed permission. See the [migration guide](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/tool-migration.md) and [#204](https://github.com/rdlabo-dev/agent-inside/pull/204).
- Actions must declare `approval`. Supply a preview for required or dynamic approval. A changed preview requires a fresh decision. Before deploying, drain old approvals, reconcile uncertain writes with their original keys and change `execution.version`. Keep conditional updates and idempotency in your service.
- Pass `model` when registering an agent directly in [TypeScript](https://github.com/rdlabo-dev/agent-inside/pull/211) or [Python](https://github.com/rdlabo-dev/agent-inside/pull/212). Close interrupted Python streams explicitly and handle settlement errors.
- Upgrade Core clients before enabling new approvals. The 0.1.0 client silently drops `changes`, `warnings` and `title`. Keep old clients on the old route until you verify the full approval display, even for untitled actions.
- MCP tool names must match `^[A-Za-z0-9._-]{1,128}$`, including generated preview names. Update callers and permission maps together.
- Check [reviewer routing](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/providers/chat-completions.md#migrating-independent-reviewers). The primary connection now handles classification even with a separate reviewer. The AI SDK entry still takes `provider`.
- Auth now requires matching Core as a peer. Keep NestJS and OpenTelemetry on the same release. Their exported APIs are unchanged.
- For [rolling upgrades](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/execution.md#rolling-upgrades), deploy readers that accept `previewVersion: 1` before enabling new writers. Route unresolved approvals and claims to the original runtime, including during rollback ([#217](https://github.com/rdlabo-dev/agent-inside/pull/217)).
- Workspace grants and delegated tokens now enforce resource restrictions. Review OAuth scopes, step-up handling and MCP tool results against the [updated authorization and MCP behavior](https://github.com/rdlabo-dev/agent-inside/pull/171).

### Installation and runtime

- Upgrade the `@agent-inside` npm packages you use together to 0.2.0. Core includes the Rust turn runtime as WebAssembly. JavaScript consumers need no Rust installation.
- Python wheels target CPython 3.12 on Linux x86_64 (manylinux) and macOS arm64. Install `agent-inside==0.2.0` in a clean environment and import `agent_inside`. The [Python guide](https://github.com/rdlabo-dev/agent-inside/blob/v0.2.0/docs/python.md) covers the optional Chat Completions adapter and [versioned approval and write recovery](https://github.com/rdlabo-dev/agent-inside/pull/216). Keep unfinished Python actions on their original journal.
- Use [Chat Completions](https://github.com/rdlabo-dev/agent-inside/pull/195) directly for generation and review. Usage accounting preserves [cached tokens](https://github.com/rdlabo-dev/agent-inside/pull/207) across model operations. Write recovery retains the [approved budget scope](https://github.com/rdlabo-dev/agent-inside/pull/214).

[Compare v0.1.0 and v0.2.0](https://github.com/rdlabo-dev/agent-inside/compare/v0.1.0...v0.2.0)

## 0.1.0

This is the first stable npm release of Agent Inside. Define a tool once and use it in an in-app assistant and an MCP server.

### Choose your packages

- [Core](https://www.npmjs.com/package/@agent-inside/core/v/0.1.0) runs tools, streams replies, tracks usage and supports approval and recovery. Start with `npm install @agent-inside/core@0.1.0`. A custom provider needs neither AI SDK nor Zod.
- [MCP](https://www.npmjs.com/package/@agent-inside/mcp/v/0.1.0) serves shared tools over Streamable HTTP. [Auth](https://www.npmjs.com/package/@agent-inside/auth/v/0.1.0) adds personal access tokens and OAuth integration.
- [OpenTelemetry](https://www.npmjs.com/package/@agent-inside/otel/v/0.1.0) connects execution to your telemetry setup. [NestJS](https://www.npmjs.com/package/@agent-inside/nestjs/v/0.1.0) registers agents and MCP servers for dependency injection.

### Execution and adoption

- A user correction can redirect a lookup during review. Read review considers partial evidence and the meaning of supplied arguments. OpenAI Chat and Responses request a single local tool call when the runtime allows one per step.
- Auth supports configurable personal token lifetimes, including fractional days. The default choices remain 7, 30 and 90 days. The MySQL adapter can record last use and show recently expired personal tokens. History never extends access or changes OAuth lifetimes.
- The runtime returns action receipts directly. Keep permissions and checks for current business state in the host. Use durable execution keys when a write must survive a restart.
- Moving from a source preview or alpha build? Replace local archives with matching 0.1.0 packages. MCP, NestJS and OpenTelemetry require Core 0.1.0. Review [peer dependencies](https://github.com/rdlabo-dev/agent-inside/blob/v0.1.0/docs/README.md#compatibility-before-10) and test stored snapshots and pending approvals before switching traffic. Keep snapshots private and preserve them unchanged.
- The original Serverless NestJS example remains available under [examples/serverless-nestjs](https://github.com/rdlabo-dev/agent-inside/tree/v0.1.0/examples/serverless-nestjs).

[Getting started](https://github.com/rdlabo-dev/agent-inside/tree/v0.1.0#readme) · [Examples](https://github.com/rdlabo-dev/agent-inside/tree/v0.1.0/examples) · [Execution guide](https://github.com/rdlabo-dev/agent-inside/blob/v0.1.0/docs/execution.md) · [Release PR](https://github.com/rdlabo-dev/agent-inside/pull/135) · [Read review](https://github.com/rdlabo-dev/agent-inside/pull/134)
