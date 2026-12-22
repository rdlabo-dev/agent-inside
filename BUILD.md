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
./check.sh
```

Use `./build.sh` after editing sources. The checks pack the three npm packages, install the core tarball and Python wheel in a temporary project, and call the same functions before adding MCP. They then install the MCP and auth tarballs and the wheel extra, type-check the public declarations and run the SDK journeys there. Package installation can access npm and PyPI. The agent loads the extension on its first turn. TypeScript loads the newly compiled Wasm only when running a turn. Test model calls and official MCP clients run locally without an API key or listener.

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

- Rust owns single-turn progression, correction after rejection, duplicate read suppression and stopping after five generation requests. When actions are available, a final answer based only on reviewed ordinary reads skips a second check. Estimates and replies without tool evidence (including greetings) still undergo review for unsupported completion claims. This check uses the proposed answer and conversation evidence. It omits the app instructions and current screen data supplied to generation and tool review. It cannot validate business outcomes or enforce an output format. Only a verified receipt sets the action status. Each proposed read must pass input validation and review. Only accepted results become evidence.
- The host owns identity and business authorization. Resolve trusted context for every request. Use a scoped service that enforces its own access rules. An enabled predicate controls visibility and is checked again around execution. MCP requires an explicit grant for every registered tool. Optional OAuth middleware connects to the issuer’s verifier.
- The tests exercise legacy and 2026-07-28 Streamable HTTP clients, including private read revocation, bad inputs, array output and object output. The MCP change tests also cover host approval, rejection, changed terms, revoked access and lost replies. They do not implement a complete authorization server or certify every protocol feature.
- The store uses the new snapshot format. No migration from previous SDK versions is included. See [paging and conversation limits](#paging-and-conversation-limits).
- [test/cases.json](test/cases.json) supplies the same scripted provider steps and expected service calls to both bindings. This measures control flow and forbidden dispatches. Live model accuracy, billed tokens and latency remain unmeasured.

## Paging and conversation limits

For a count or total, let the app calculate it. To browse, expose a normal read tool returning `{ items, nextCursor }` through its public result schema. Validate the cursor and access to each page in the app. See the [TypeScript](test/agent.mjs) and [Python](test/agent.py) examples.

A turn allows five generations. Four page reads leave one generation for an answer if no corrections were needed. The last generation offers only authorized changes. A model that still requests a read or estimate stops with `max_steps` before review or execution. A proposed change can still go through review and preview for human approval. Accumulated evidence can hit `limit` earlier because the serialized runtime command must fit in 16 KiB before prior conversation is attached.

Only questions and final replies carry into later turns. Tool results and cursors do not carry over automatically. The runtime drops oldest pairs first to fit 32 pairs and 16 KiB of serialized history, without summarizing. The latest action receipt is an exception. The runtime can drop its question and keep the receipt even if the serialized history still exceeds 16 KiB. Pending approvals are stored separately. Scope storage to the guest and resource even when the same tools are available. Recheck important facts with the service. Generated text can incorrectly claim success after a read.

## Observing calls

Wrap `run`, `resume` and `restore` in the host's tracer. Record the operation, finish reason and reported token count. Use `onProgress` or `on_progress` for generation, review and read events. These events do not time writes or recovery. Keep user data out of traces. Isolate exporter failures inside the observer. A throwing progress callback interrupts the operation.

## App HTTP endpoint

Use one authenticated POST route. In TypeScript return `agent.handle(request, { context })`. In Python await `agent.handle(scope, receive, send, context=context)` from an ASGI HTTP route. Authorize each thread against the current owner in the scoped store before loading it. The host owns authentication and CSRF protection. Reopening across requests requires storage.

Send UTF-8 JSON up to 64 KiB. Larger bodies return 413. Invalid messages return 400 before streaming begins. Use only the fields shown below and pass UUIDs back unchanged. Both SDKs trim questions like JavaScript `String.trim()` and reject empty questions.

Start with `{ "question": "A table for four?" }`. Use the returned `threadId` with the next question. If a first request stops before saving anything, retry without an ID. Reopen with `{ "threadId": "...", "restore": true }` or submit the displayed choice with `{ "threadId": "...", "actionId": "...", "approved": true }`. JSON and SSE expose the action ID only with a pending interrupt, at the top level. Clients cannot supply context or spending limits. Request `text/event-stream` for progress followed by a result. Disconnecting stops waiting for the answer. In Fetch, cancellation before dispatch prevents the write. Once execution starts, the server still records its receipt. Always restore an uncertain write before offering another change.

Rust limits questions to 16 KiB and serialized model requests to 64 KiB before adding attachments. Enforce attachment limits in the host. See [models](docs/README.md#models-and-structured-output).

A host may set `tokenBudget` or `token_budget` per request. The SDK reports `totalTokens` or `total_tokens` when the provider supplies usage. Each generation and review counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.

## Performance on τ-bench text-v1

Run this from a clean checkout after setup. The [official runner](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/running-the-benchmark.md) owns the released frame, policy, simulator, tool execution, evaluator and aggregation. Python 3.12 includes the audioop import required by this revision even for text. Keep the checkout and its dependencies out of the SDK.

```sh
gh repo clone sierra-research/tau2-bench dist/tau -- --filter=blob:none --no-checkout
git -C dist/tau checkout --detach 9daa383b5fe51615248e320759c86a9e100ba5fa
uv sync --project dist/tau --frozen --no-dev --python 3.12
npm run benchmark
```

The default dry run prints the resolved models and task counts without calling a model. Add `-- --official` to preview final verification. Only `--live` starts paid trials.

| Profile | Agent and active tool reviewer | User simulator | Communication judge | Assertion judge |
| --- | --- | --- | --- | --- |
| Development (default) | GPT-6 Luna | GPT-6 Luna | GPT-6 Luna | GPT-6 Luna |
| Final verification (`--official`) | GPT-6 Luna | GPT-5.5 | GPT-5.5 | GPT-5.4 mini |

All Luna calls use Chat Completions with `reasoning_effort: none` for tool support. The model ID is an alias, so compare targets within the same run. The development worker overrides the pinned assertion model locally. Final verification inherits the released simulator and judges. Keep the profiles separate because the simulator and judges can change the measured outcome. Both profiles use custom agent orchestration.

Each target uses the same simulator settings, single-call tool interface and domain instructions within a profile. The Vercel AI SDK baseline (`vercel-ai-sdk`) calls `generateText` directly with a five-step limit. Agent Inside uses its normal five-generation limit, thread and reviews. The τ-bench target (`llm_agent`) uses the stock Python loop and its own stopping rules. For the Node targets, each conversation starts a fresh Node process and each simulator observation returns to the pending tool call. No hidden task data or expected answer is passed to Node.

**Scope:** [custom text agent](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/leaderboard-submission.md#standard-and-custom-submissions). This is a comparison of orchestration under the official evaluator. It is ineligible for a standard text claim. All tools, including simulated mutations, are requests for observations through read proxies. Only the official synthetic environment executes them. Never connect this adapter to app data or production tools. The benchmark does not test host approval, recovery or authorization. With no SDK actions, answer review never runs. The only ablation replaces tool review with a local accept. It does not change the SDK.

### Optional OpenAI Agents SDK

Install the comparison SDK separately. This also enables its offline test in `benchmark/check.py`.

```sh
npm install --prefix dist/agents --ignore-scripts --save-exact @openai/agents@0.25.0 openai@7.80.0
npm run benchmark -- --target vercel-ai-sdk --target openai-agents --target next
```

The opt-in `openai-agents` target uses Chat Completions, five turns per user message, the simulator's original tool schemas and no tracing. Its cache key includes the separate lockfile. Add `--live` only for a paid run.

### Paid comparison

Start with a clean build, a provider spending limit and an explicit key. Both simulator and judge calls incur costs. The default comparison uses Vercel AI SDK, τ-bench and the candidate. Repeat `--target` to select specific harnesses. The first target is the comparison baseline.

| Suite | Tasks per target | Selection |
| --- | ---: | --- |
| `pilot` | 3 | First task per domain in English |
| `quick` (default) | 36 | First two tasks per domain and language, in released order |
| `full` | 900 | All 18 cells, 50 tasks each |

Pilot and quick scores are exploratory. Translations reuse scenarios. Only the full suite can yield an overall score. CI runs offline checks only. Omit `--live` to preview the plan.

```sh
npm run benchmark -- --live --suite pilot
npm run benchmark -- --live --ablation
npm run benchmark -- --live --target vercel-ai-sdk --target next
npm run benchmark -- --live --target llm_agent --refresh
npm run benchmark -- --live --official --suite full
```

To compare against main, fetch it, run `git worktree add --detach dist/main origin/main` and `(cd dist/main && ./setup.sh)`, then use `--target main --target next`.

Keep `dist/benchmarks/<profile>/` private and persistent. The official runner resumes incomplete work and expands pilot to quick. A completed selection reuses recorded trials without model calls. Full runs are separate. Use `--refresh` with a specific target to start a new generation without deleting old results, especially after provider changes behind an alias. Avoid simultaneous runs of the same configuration. The cache separates benchmark, profile, target, adapter and model. Node targets include SDK dependency versions. Only Agent Inside targets include the checkout revision and a digest of the compiled JavaScript and Wasm. Rebuild after changing revisions. The digest identifies the executed build but cannot prove its source revision. When external results exist under different conditions, explicitly request a refresh before paying for replacement trials.

Each comparison links its per-target archives, including the official plan, results and evaluator export. `versions.json` records settings for new runs. `comparison.json` separates overall and requested scores, distinguishes new runs, resumed plans and complete cache hits and records paired changes from the first target. The Python standard agent has no Node usage log. The runner decides how infrastructure errors affect scores. Agent totals include retries and cover reported input, cached input (part of input), output, elapsed agent seconds including startup, and LiteLLM cost estimates in USD. These are separate from scoring and exclude simulator and judge costs. Missing usage, a disconnected harness (even on a successful retry), or incomplete coverage leaves totals null. The message log retains known tokens before a disconnect. A harness that runs out of steps returns an agent stop for official evaluation. Inspect `agent.jsonl` and the provider bill. No automatic submission.

## Scripted regressions and Playground

After setup, install Promptfoo separately. These checks assert the exact answer and actual lookup sequence. Missing color must cause no lookup. A mistaken blue proposal must be corrected before fetching red. Synthetic token counts check accounting only.

```sh
npm install --prefix dist/promptfoo --ignore-scripts --no-audit --no-fund promptfoo@0.128.0
PATH="$PWD/dist/promptfoo/node_modules/.bin:$PATH" npm run eval:promptfoo
INSIDE_TAU_PROFILE=development INSIDE_TAU_TARGET=next PYTHONPATH="$PWD/benchmark" LITELLM_LOCAL_MODEL_COST_MAP=True dist/tau/.venv/bin/python benchmark/check.py
```

The last command needs the τ-bench checkout above. It exercises the worker registration and real retail calculator with scripted model responses. It produces no benchmark score. Keep the independent approval, isolation and recovery checks in `./check.sh`.

After the SDK build, run `cd playground && npm ci && npm test && npm run build`. Pyodide loads its matching Pydantic wheels at build time. The browser bundle serves them locally. The walkthrough keeps the reservation on the current thread. Choose **Decline** to continue without a write.

### Application journeys

Run `node test/app-journeys.mjs` after building. These in-memory fixtures cover a booking quote followed by a changed decision, an order on a selected item, and an editable draft with and without screen data. They exercise the SDK without touching a production app or database. The stores only support sequential tests. Use the [host guarantees](docs/concepts/approval.md#what-the-host-guarantees) in a real application.

For an optional paid pass, run `node test/app-journeys.mjs --live ./model.mjs` with a trusted module exporting a default model and a spending limit enforced by your provider or adapter. This sends synthetic Japanese requests to the model. The same assertions check the approved quantity, saved record, stale decisions and cross-store isolation. The offline suite uses scripted responses and measures no model accuracy.
