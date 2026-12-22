# Build and test Agent Inside

The TypeScript packages and Python wheel share a Rust runtime. To use the SDK without building it, [start with a lookup](docs/README.md).

## Build and check

The tested host is Linux x86-64 with Node 24, npm, uv, CPython 3.12 and Rust 1.100.1. Install the development tools once.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt,clippy --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN=1.100.1
cargo install cargo-arc --version 0.6.2 --locked --debug
cargo install wasm-bindgen-cli --version 0.2.105 --locked
./setup.sh
npm test
```

Use `npm run build` after editing sources. The checks pack the three npm packages, install the core tarball and Python wheel in a temporary project, and call the same functions before adding MCP. They then install the MCP and auth tarballs and the wheel extra, type-check the public declarations and run the SDK journeys there. Package installation can access npm and PyPI. The agent loads the extension on its first turn. TypeScript loads the newly compiled Wasm only when running a turn. Test model calls and official MCP clients run locally without an API key or listener.

## Check the same read across entry points

[Run the offline comparison](docs/README.md#compare-chat-and-mcp-offline). The [TypeScript](test/tools.ts) and [Python](test/tools.py) fixtures expose available times and the total price. The private note must stay out of the result. The [TypeScript](test/providers.mjs) and [Python](test/providers.py) transport tests exercise provider requests locally.

### Protocol boundaries

- [MCP Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) requires validation, access control, rate limiting and sanitized results. Mount the handler behind the host's rate limiter and supply trusted context on each request. Explicitly enable only reads with public output fields. Both bindings filter discovery, recheck calls after revocation and validate structured output. They also return the recommended JSON text. Invalid results become generic tool errors. Actions require a host approval handler and durable storage.
- The official SDKs handle [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) and negotiation. The tests exercise pinned 2026-07-28 and legacy clients, including invalid Origin (403). Route only trusted hosts, preserve Origin through proxies and construct Fetch URLs from a trusted public origin.
- [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) is optional. The tool predicate checks app permissions only. For OAuth-protected deployments the host must implement resource metadata and challenges, verify the token and audience, enforce scopes and derive context from that identity. Never forward the bearer token to tools. The local tests exercise discovery and revocation with test verifiers. See [MCP authorization](docs/README.md#mcp-and-authorization).
- [AI SDK V4](https://ai-sdk.dev/providers/community-providers/custom-providers) and [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) supply non-streaming model responses. Validate generated arguments locally. A truncated review cannot authorize a call. The app owns provider credentials and the connection.

## Approval and recovery

See [thread examples](docs/README.md#guides-by-language) and [host guarantees](docs/concepts/approval.md#what-the-host-guarantees) for the application contract.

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

Send UTF-8 JSON up to 64 KiB. Larger bodies return 413. Invalid messages return 400 before streaming begins. Use only the fields shown below and pass UUIDs back unchanged. Both SDKs trim questions like JavaScript `String.trim()` and reject empty questions.

Start with `{ "question": "A table for four?" }`. Use the returned `threadId` with the next question. If a first request stops before saving anything, retry without an ID. Reopen with `{ "threadId": "...", "restore": true }` or submit the displayed choice with `{ "threadId": "...", "actionId": "...", "approved": true }`. JSON and SSE expose the action ID only with a pending interrupt, at the top level. Clients cannot supply context or spending limits. Request `text/event-stream` for progress followed by a result. Disconnecting stops waiting for the answer. In Fetch, cancellation before dispatch prevents the write. Once execution starts, the server still records its receipt. Always restore an uncertain write before offering another change.

Rust limits questions to 16 KiB and serialized model requests to 64 KiB before adding attachments. Enforce attachment limits in the host. See [models](docs/README.md#models-and-structured-output).

A host may set `tokenBudget` or `token_budget` per request. The SDK reports `totalTokens` or `total_tokens` when the provider supplies usage. Each generation and review counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.

## Offline comparison and Playground

After `./setup.sh`, run `npm run eval:offline` for native AI SDK and the installed workspace build. For the third target run `./setup.sh` in a separate checkout of main, then run `node test/compare.mjs ../main` here. Only the comparator imports that checkout. The archived build at `3d41b0a` uses its own AI SDK decision adapter.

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

Run `node test/app-journeys.mjs` after building. These in-memory fixtures cover a booking quote followed by a changed decision, an order on a selected item, and an editable draft with and without screen data. They exercise the SDK without touching a production app or database. The stores only support sequential tests. Use the [host guarantees](docs/concepts/approval.md#what-the-host-guarantees) in a real application.

For an optional paid pass, run `node test/app-journeys.mjs --live ./model.mjs` with a trusted module exporting a default model and a spending limit enforced by your provider or adapter. This sends synthetic Japanese requests to the model. The same assertions check the approved quantity, saved record, stale decisions and cross-store isolation. The offline suite uses scripted responses and measures no model accuracy.
