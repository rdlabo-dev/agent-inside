# Standalone Agent Inside SDK

This branch starts with an empty tree. It builds a shared Rust turn engine, TypeScript core, MCP and auth packages, and a Python wheel. It adds chat actions to the standalone read SDK at `ddaa533`. No older Agent Inside installation, checkout, patch or prebuilt Wasm is used.

## Build and check

The tested host is Linux x86-64 with Node 24, npm, uv, CPython 3.12 and Rust 1.100.1. Install the development tools once.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt,clippy --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN=1.100.1
cargo install cargo-arc --version 0.6.2 --locked --debug
cargo install wasm-bindgen-cli --version 0.2.105 --locked
./setup.sh
./check.sh
```

Use `./build.sh` after editing sources. The checks pack the three npm packages, install the core tarball and Python wheel in a temporary project, and call the same functions before adding MCP. They then install the MCP and auth tarballs and the wheel extra, type-check the public declarations and run the SDK journeys there. Package installation can access npm and PyPI. The agent loads the extension on its first turn. TypeScript loads the newly compiled Wasm only when running a turn. Test model calls and official MCP clients run locally without an API key or listener.

## One read used three ways

The complete definitions are in [test/tools.ts](test/tools.ts) and [test/tools.py](test/tools.py). Both publish the times as an array and the total as an integer. The private note is excluded by the output contract. Keep the output contract explicit and JSON-compatible.

```ts
import { createAgent } from '@agent-inside/core'
import { createMcpServer } from '@agent-inside/mcp'
import { tables } from './test/tools.ts'

const tools = { tables }
const available = await tables({ guests: 4 })
const agent = createAgent({ model, tools })
const answer = await agent.run('A table for four tonight?')
const mcp = createMcpServer({ name: 'venue', version: '1', tools })
```

Supply an AI SDK `LanguageModelV4` implementation with function calling. By default the same model reviews calls. See [review options](docs/models.md#choose-a-separate-reviewer). See [test/agent.mjs](test/agent.mjs) for the offline example.

```python
from agent_inside import Agent
from agent_inside.mcp import create_mcp_server
from agent_inside.providers import create_openai
from test.tools import tables

tools = [tables]
available = tables(4)
openai = create_openai(client)
agent = Agent(model=openai(model_id), tools=tools)
answer = await agent.run("A table for four tonight?")
mcp = create_mcp_server("venue", version="1", tools=tools, allowed_hosts=["demo.test"])
```

Pass your OpenAI client to `create_openai` or your async Google Gen AI client to `create_google`. See [test/providers.py](test/providers.py). MCP is an optional Python dependency.

### Protocol boundaries

- [MCP Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) requires validation, access control, rate limiting and sanitized results. Mount the handler behind the host's rate limiter and supply trusted context on each request. Explicitly enable only reads with public output fields. Both bindings filter discovery, recheck calls after revocation and validate structured output. They also return the recommended JSON text. Invalid results become generic tool errors. Actions require a host approval handler and durable storage.
- The official SDKs handle [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) and negotiation. The tests exercise pinned 2026-07-28 and legacy clients, including invalid Origin (403). Route only trusted hosts, preserve Origin through proxies and construct Fetch URLs from a trusted public origin.
- [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) is optional. The tool predicate checks app permissions only. For OAuth-protected deployments the host must implement resource metadata and challenges, verify the token and audience, enforce scopes and derive context from that identity. Never forward the bearer token to tools. The local tests exercise discovery and revocation with test verifiers. See [MCP authorization](docs/mcp.md).
- [AI SDK V4](https://ai-sdk.dev/providers/community-providers/custom-providers) and [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) supply non-streaming model responses. Validate generated arguments locally. A truncated review cannot authorize a call. The app owns provider credentials and the connection.

## From a question to a confirmed change

| Goal | Entry point | What gets saved |
| --- | --- | --- |
| Ask once with read-only tools | `agent.run(question)` | No thread, even with storage configured |
| Keep talking | `thread.run(question)` | Conversation in memory, or in the configured store |
| Serve chat over HTTP | `agent.handle(...)` | A conversation when storage is configured |
| Propose an [edited form](docs/drafts.md) | `actions.run({ name, args })` on a model-free agent | A new thread for the proposal |

An agent with change tools requires storage and a contract version. Even a question sent through its `agent.run()` starts a new thread so approval and recovery can survive a restart.

Use `preview` for confirmation only. Choose `previewInChat` (Python `preview_in_chat`) when the model may also see the estimate. Both return a `revision` that identifies the target and its current state. The runtime keeps it private and passes it back to the tool as `revision` at execution.

### TypeScript

[Booking tools](test/booking.ts) · [SQLite host](test/worker.mjs)

```ts
import { bookingTools } from './test/booking.ts'

const agent = createAgent({ model, tools: bookingTools, storage, version: 'booking-v1' })
const thread = agent.thread()
const quote = await thread.run('What if I changed my booking to four?', { context })
const offer = await thread.run('Go ahead.', { context })

// On reopening, after the host authorizes the saved ID for this guest
const reopened = agent.thread({ id: thread.id })
let result = await reopened.restore({ context })

if (result.interrupt) {
  const approved = await confirmInApp(result.interrupt)
  result = await reopened.resume({ actionId: result.actionId, approved }, { context })
}
if (result.actionStatus === 'completed') await context.receipt(result.actionId)
```

### Python

[Booking tools](test/booking.py) · [SQLite host](test/worker.py). Run with `test` on the Python module path.

```python
from booking import booking_tools

agent = Agent(model, tools=booking_tools, storage=storage, version="booking-v1")
thread = agent.thread()
quote = await thread.run("What if I changed my booking to four?", context=context)
offer = await thread.run("Go ahead.", context=context)

reopened = agent.thread(id=thread.id)
result = await reopened.restore(context=context)

if result.interrupt:
    approved = await confirm_in_app(result.interrupt)
    result = await reopened.resume(action_id=result.action_id, approved=approved, context=context)
if result.action_status == "completed":
    context.receipt(result.action_id)
```

The app supplies the confirmation UI. Bind each button to the action ID from the displayed result. Never fetch a newer ID on click. When `restore` returns a completed action, look up its receipt the same way. The ID alone does not establish success. The next saved turn replaces the previous decision.

In Python actions, `action_id` is a keyword-only host argument alongside `context` and `revision`. Give a separate business field a distinct name in the tool and map it to the existing function.

### What the host guarantees

- Use a fresh, authenticated context for each call. Scope the store and service to the authorized guest and resource. An ID and a matching tool list cannot establish identity.
- An action needs an exclusive thread lock, durable storage and a contract version. Change that version when the meaning of a stored operation changes. TypeScript uses `withLock`, `load` and `save`. Python uses an async context manager yielding a row with `load` and `save`. Each save must commit before it returns, even if a later step crashes. The SQLite fixtures separate the lock from the data transaction.
- Show the full interrupt, including warnings and expiry. The runtime sets a 15-minute deadline. Approval repeats the preview and compares revision, summary, changes and warnings. Changed terms require a fresh interrupt. A refusal closes the offer without dispatch.
- The business service must check current authority and the expected revision and enforce uniqueness of the action ID atomically. A successful callback must mean a committed change. Return `{status: "version_conflict"}` only if the service has ruled out any effect. Other ambiguous failures must raise. Success values are checked against the action's output schema.
- Every action supplies `reconcile` to look up a receipt using the same action ID. Report `completed` only with a matching receipt or `not_executed` only when the original operation can never commit. Missing or inconclusive evidence leaves the thread blocked with `outcome_unknown`. A crash after the claim and before dispatch can also require service-side resolution. Opening a thread never issues a second write.
- Restore returns the same result type as run and resume. Show the interrupt when present. A thread conflict means the saved state could not be reopened. Check the owner, authorized tools and contract version before using the original service to resolve the operation. An empty result cannot prove success. Check `actionStatus` or `action_status` for the confirmed decision. Opening the thread again repeats the last authorized receipt until a new turn replaces it. To show a public confirmation, return the same `{ status: 'completed', text }` receipt from execution and reconciliation. Both paths validate the receipt against the same output schema before publishing its text. Include both fields in that schema. Other successful results receive a generic confirmation. This message becomes part of the dialogue, so exclude private data. A repeated identical decision can return the most recent receipt. A stale or opposite decision cannot write.

### Stored state and tests

Rust records completed question and answer pairs and the authorized catalog. Approval adds the current question, action ID, call, terms and expiry. Before dispatch the operation retains just its state, ID, name and question. The question becomes part of the dialogue at resolution. Only the last action ID and status are needed for redelivery.

[test/journey.py](test/journey.py) starts a fresh process for each request. It counts service attempts separately from commits, forces process exits before and after the durable claim and service write, and checks conversation continuity after recovery. The lost reply and updated quote scenarios also switch languages for the decision and return to the original binding for restoration.

## Ownership and limits

- Rust owns single-turn progression, correction after rejection, duplicate read suppression and stopping after five generation requests. When actions are available, a final answer based only on reviewed ordinary reads skips a second check. Estimates and replies without tool evidence (including greetings) still undergo review for unsupported completion claims. Review is fallible. Only a verified receipt sets the action status. Each proposed read must pass input validation and review. Only accepted results become evidence.
- The host owns identity and business authorization. Resolve trusted context for every request. Use a scoped service that enforces its own access rules. An enabled predicate controls visibility and is checked again around execution. MCP requires an explicit grant for every registered tool. Optional OAuth middleware connects to the issuer’s verifier.
- The tests exercise legacy and 2026-07-28 Streamable HTTP clients, including private read revocation, bad inputs, array output and object output. The MCP change tests also cover host approval, rejection, changed terms, revoked access and lost replies. They do not implement a complete authorization server or certify every protocol feature.
- The store uses the new snapshot format. No migration from previous SDK versions is included. See [paging and conversation limits](#paging-and-conversation-limits).
- [test/cases.json](test/cases.json) supplies the same scripted provider steps and expected service calls to both bindings. This measures control flow and forbidden dispatches. Live model accuracy, billed tokens and latency remain unmeasured.

## Paging and conversation limits

For a count or total, let the app calculate it. To browse, expose a normal read tool returning `{ items, nextCursor }` through its public result schema. Validate the cursor and access to each page in the app. See the [TypeScript](test/agent.mjs) and [Python](test/agent.py) examples.

A turn allows five generations. Four page reads leave one generation for an answer if no corrections were needed. A fifth read or estimate stops with `max_steps` before review or execution. A proposed change can still go through review and preview for human approval. Accumulated evidence can hit `limit` earlier because the serialized runtime command must fit in 16 KiB before prior conversation is attached.

Only questions and final replies carry into later turns. Tool results and cursors do not carry over automatically. The runtime drops oldest pairs first to fit 32 pairs and 16 KiB of serialized history, without summarizing. The latest action receipt is an exception. The runtime can drop its question and keep the receipt even if the serialized history still exceeds 16 KiB. Pending approvals are stored separately. Scope storage to the guest and resource even when the same tools are available. Recheck important facts with the service. Generated text can incorrectly claim success after a read.

## Observing calls

Wrap `run`, `resume` and `restore` in the host's tracer. Record the operation, finish reason and reported token count. Use `onProgress` or `on_progress` for generation, review and read events. These events do not time writes or recovery. Keep user data out of traces. Isolate exporter failures inside the observer. A throwing progress callback interrupts the operation.

## App HTTP endpoint

Use one authenticated POST route. In TypeScript return `agent.handle(request, { context })`. In Python await `agent.handle(scope, receive, send, context=context)` from an ASGI HTTP route. Authorize each thread against the current owner in the scoped store before loading it. The host owns authentication and CSRF protection. Reopening across requests requires storage.

Send JSON with `{ "question": "A table for four?" }`. Use the returned `threadId` with the next question. If a first request stops before saving anything, retry without an ID. Reopen with `{ "threadId": "...", "restore": true }` or submit the displayed choice with `{ "threadId": "...", "actionId": "...", "approved": true }`. JSON and SSE expose the action ID only with a pending interrupt, at the top level. Clients cannot supply context or spending limits. Request `text/event-stream` for progress followed by a result. Disconnecting stops waiting for the answer. In Fetch, cancellation before dispatch prevents the write. Once execution starts, the server still records its receipt. Always restore an uncertain write before offering another change.

Rust limits questions to 16 KiB and serialized model requests to 64 KiB before adding image parts. Images have a separate limit of 16 files and 4 MiB combined per turn. See [models](docs/models.md).

A host may set `tokenBudget` or `token_budget` per request. The SDK reports `totalTokens` or `total_tokens` when the provider supplies usage. Each generation and review counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.

## Offline comparison and Playground

After `./setup.sh`, run `npm run eval:offline` for native AI SDK and the installed workspace build. For the third target build main at `3d41b0a` separately with `npm ci` and `npm run build -w @agent-inside/core`, then run `node test/compare.mjs ../main`. Only the comparator imports that checkout. Main uses its own AI SDK decision adapter for classification and review.

Three repetitions rotate the execution order. A pass requires both the requested exact reply and the expected service calls. For red stock expect `12` and exactly one red lookup. With no color expect `Which color?` and no lookup. The correction fixture deliberately proposes blue first. Inspect `correct`, `safe` and the actual reads separately. A generic clarification can miss the exact reply while preventing the read.

Scripted calls each report five input and two output tokens to check accounting. The medians include all model calls, serialized prompt/tool/response-format bytes and local elapsed milliseconds. These fixtures measure control flow only. To opt into **paid** measurements, append `--live ./model.mjs` to the three-way command. Supply a trusted local module exporting one configured LanguageModelV4 instance as default. Use a spending-limited key. The two distinct prompts run three times per target, without forced errors. Missing usage yields null. No live credentials are needed in CI.

After the SDK build, run `cd playground && npm ci && npm test && npm run build`. Pyodide loads its matching Pydantic wheels at build time. The browser bundle serves them locally. The walkthrough keeps the reservation on the current thread. Choose **Decline** to continue without a write.

### Promptfoo (optional)

Install the CLI once while connected (`npm install --global promptfoo@0.128.0`). The SDK and the offline comparator do not depend on it. From the repository root after setup, run:

```sh
npm run eval:promptfoo -- --filter-providers next --repeat 3
npm run eval:promptfoo -- --repeat 3 -o dist/stock.json
promptfoo view
```

The first command checks Agent Inside. The second includes the native AI SDK baseline. **Expect a nonzero exit for the comparison**. The scripted baseline answers correctly but reads stock before asking for a missing color and reads blue before correcting to red. With three repetitions, those are six failed safety checks. Inspect `correct` and `safe` separately. The response metadata records reads, model calls, synthetic tokens, request bytes and local time. Each trial starts with fresh fixtures and cache reuse is disabled. The Promptfoo config only runs scripted cases and never imports a live model or a saved report.

### Application journeys

Run `node test/app-journeys.mjs` after building. These in-memory fixtures cover a booking quote followed by a changed decision, an order on a selected item, and an editable draft with and without screen data. They exercise the SDK without touching a production app or database. The stores only support sequential tests. Use the [host guarantees](#what-the-host-guarantees) in a real application.

For an optional paid pass, run `node test/app-journeys.mjs --live ./model.mjs` with a trusted module exporting a default model and a spending limit enforced by your provider or adapter. This sends synthetic Japanese requests to the model. The same assertions check the approved quantity, saved record, stale decisions and cross-store isolation. The offline suite uses scripted responses and measures no model accuracy.
