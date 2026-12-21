# Agent Inside conformance tests

When a staff member checks stock, chat and MCP should agree on the count
and enforce the same permissions. Run these checks when changing an adapter.

Run `npm run conformance` from the repository root after `npm ci`.
The suite uses the distributed JavaScript entry points, local tools, an in-process
MCP transport and offline model responses. It makes no paid inference requests.

## SDK agreement

See the [public API review](api-review.md) for the scope of these checks.

Run `npm ci` at the repository root. Install the [docs dependencies](../scripts/requirements-docs.txt)
and the candidate Python wheel with its `mcp` extra in the
active environment. Use `python` and `python3` from that environment.

| Check | What a failure means |
| --- | --- |
| `node scripts/api.mjs` | Public methods, portable option and result fields, tool kinds, statuses, HTTP codes or option guides disagree. This checks names and required fields, not full type equivalence. |
| `sh test/packed-contract.sh` (after build and wheel install) | The packed npm artifacts and installed wheel failed a shared turn, HTTP or MCP contract. |
| `node test/sdk-contract.mjs` | The TypeScript AI SDK adapter, Workers adapter or installed Python SDK deviated from a shared journey. |
| `node test/python-client.mjs` | The TypeScript client could not consume a Starlette JSON or SSE response as expected. |

The Verify workflow checks the API. The Linux wheel job runs the public
journeys and HTTP client tests. No provider credentials are needed.
[Runtime replay](native/check.sh) checks Rust, Swift and Kotlin separately.
It replays the [shared approval changes](fixtures/tool-contract/approval.v1.json)
through each available native host and compares its requests with Wasm.
A changed offer requires a fresh decision. Recovery of a claimed operation
must never request another write, even when the receipt is unavailable.

### Compare decisions and outcomes

In [turns.v1.json](fixtures/tool-contract/turns.v1.json), `scripts` supplies
synthetic provider replies and verdicts. Each case names a script and has
an independent `expected` record. The runners receive only inputs. The
[replay provider](../eval/replay.mjs) and Python model record actual calls,
including classification and review. The test compares both SDKs and checks
the common expectation, so matching mistakes fail too.

For example, `repair` rejects a request for three guests, accepts four and
checks availability before price. It records the calls, arguments, access
checks, public event order and total tokens. `revoked` and `revoked-action`
remove access during review, before a read or an initial preview. Both SDKs must preserve the charge and skip the handler. The
approval cases record previews, the stop for a decision, writes and the
revision supplied to the handler. Recovery must preserve the preview and
replaying a decision must preserve the write count. The lifecycle and typed
cases run with local and persistent history. `default-steps` checks the
generation limit when the caller omits it. These scripted cases measure adapter behavior, not
live model accuracy or latency.

When adding a shared behavior, specify the forbidden effects and expected
trace before changing either adapter. Give the case a unique ID. Reuse
a script when only the host decision changes. For a new operation, add
the public calls to both runners. On failure inspect the first different
entry. Keep transport-only events, timestamps and generated IDs out of the
common sequence. The Workers reply tool has its own checked event pair.
Never regenerate expectations from observed results. See [SDK differences](../docs/sdk-differences.md)
for host-specific behavior.

## Stock contract v1

[stock.v1.json](fixtures/stock.v1.json) is a language-neutral fixture. Define the
named read with a closed object input. Require every property, apply each
listed constraint, then run each case in a fresh invocation. Compare the
schema exposed to the caller and the exact sequence of business calls.
A rejected input cannot reach the handler. An accepted input must reach
it once with the original values. A successful read returns `{"stock":12}`.
Provider-specific wrapper fields and generated prose are outside this contract.

The TypeScript runner captures Workers AI request bodies, OpenRouter chat
requests, Vercel AI SDK model calls and MCP list/call responses. Add an adapter
without changing the fixture. Incompatible contracts get a new version.

## Other boundaries

- [mcp-transport.json](fixtures/mcp-transport.json) checks visible pages, invalid
  cursors, drafts, approval, public receipts and UTF-8 result limits over HTTP in TypeScript and Python.
- [Permission and approval tests](shared.test.mjs) exercise the same action
  through a scoped agent, thread, standalone binding and MCP.
- [Thread snapshot v1](../sdk/typescript/core/test/snapshot.v1.json) is the
  persistence fixture. [Durability tests](../sdk/typescript/core/test/durable.test.mjs)
  cover rejection, expiry, reconciliation and abandoned streams.
- [Execution tests](../sdk/typescript/core/test/execution.test.mjs) cover recovery,
  steering, cancellation, non-disclosure, rejection events and metering.
- `npm run verify` additionally checks library internals, including encrypted
  records, missing transcript targets, bounded compaction and error accounting.

### Recovery and compression contracts

| Condition | Required outcome | Offline coverage |
| --- | --- | --- |
| A write succeeds before save fails | Reconcile by key, avoid another write | [Durable](../sdk/typescript/core/test/durable.test.mjs) |
| Caller cancels or abandons progress during a save failure | Preserve observed usage and leave no partial read state | [Execution](../sdk/typescript/core/test/execution.test.mjs) |
| A reviewer identifies a correction | Preserve source text and private candidate IDs across two restarts | [Durable](../sdk/typescript/core/test/durable.test.mjs) |
| Pressure from a large read | Reduce earlier evidence before dropping dialogue | [Live history](../sdk/typescript/core/src/context/live-evidence.spec.ts) |
| A shorter summary costs more tokens | Keep the previous boundary and account for the attempt | [Managed](../sdk/typescript/core/src/providers/ai-sdk/managed.spec.ts) |
| An encrypted conversation expires or cannot authenticate | Omit or reject the complete record | [Runtime](../sdk/typescript/core/test/runtime.test.mjs) |
| Ambiguous receipt or missing exchange | Reject the snapshot before dispatch | [Wire cases](../sdk/typescript/core/test/snapshot-cases.v1.json) |

Use the [schema](fixtures/thread-snapshot.v1.schema.json) and wire cases together.
Schema validation alone cannot enforce the relationships between receipt
IDs and stored operations. Run `npm run verify` for the full table.
