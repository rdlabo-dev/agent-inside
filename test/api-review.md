# Public API review, 2026-12-21

The original inventory covered 160 named exports across 23 entry points.
TypeScript exposes 76 names across 12 entry points. Python exposes 10 across 3.
Counts include types and count each import path separately.
The TypeScript API reports and Python module exports remain authoritative.
This snapshot records why the public boundaries exist.

## What an application must be able to do

1. Reuse a business function and its input, output and availability checks.
2. Answer a question with validated evidence, including repair and stop decisions.
3. Show a quote, decline or approve it, then recover without duplicating a write.
4. Expose the same operations over MCP and honor revocation after listing.
5. Apply a caller's remaining allowance and report usage even on failure.
6. Preserve those outcomes across SDKs, including streaming and recovery.

## Retained entry points

TypeScript paths below omit `@agent-inside/`. An integration can be necessary
for its own users while remaining optional for a basic chat.

| Entry | Named exports | Reason |
| --- | --- | --- |
| `auth` | `Access`, `AuthOptions`, `Grant`, `Identity`, `OAuthVerifier`, `PersonalToken`, `Principal`, `ResourceAuth`, `TokenInput`, `TokenStore`, `createAuth` | Validate a token for the resource and pass the verified identity and grant to the host. Personal tokens use the same revocation boundary. |
| `auth/cloudflare` | `cloudflare` | Adapt a private authorization Service Binding to MCP without bundling the issuer. |
| `core` | `Agent`, `AgentEvent`, `PortableAction`, `PortableRead`, `RunResult`, `StreamedRun`, `Thread`, `ToolKind`, `ToolPreview`, `ToolServices`, `Tools`, `createAgent`, `tool` | Define operations, run and observe a turn, carry the caller’s context, persist threads and resume a reviewed change. Storage and HTTP integration are optional. |
| `core/server` | `AgentErrorCode`, `AgentInput`, `AgentOf`, `AgentOptions`, `AgentStorage`, `FinishReason`, `Interrupt`, `RunEvent`, `RunOptions`, `ThreadRunOptions`, `ThreadStore`, `Usage`, `agentError`, `errorMessage`, `memoryThreadStore`, `readAgentRequest` | Attach HTTP handlers, errors, metering and storage to the host. |
| `core/provider` | `DecisionProvider`, `DirectProvider`, `Provider`, `ProviderOptions`, `StructuredTransport`, `defineProvider` | Connect a custom provider and report model capabilities. |
| `core/client` | `AgentClient`, `AgentClientError`, `ClientResult`, `createAgentClient`, `createReplyDecoder` | Send messages and decode streams. The [host posts approval decisions](../examples/typescript/approval-chat.mjs) to its own endpoint. |
| `core/cloudflare` | `DirectProvider`, `WorkersProviderBinding`, `WorkersProviderOptions`, `workersJev`, `workersProvider` | Use Workers bindings for inference and separate decisions without an HTTP proxy. |
| `core/tools` | `BoundTools`, `ToolContext`, `bindTools`, `pageToolResult` | Project approved actions and page long tool results for direct callers. This paging is separate from MCP list cursors. |
| `core/ai-sdk` | `decisions` | Convert an AI SDK model to a decision callback. |
| `core/openrouter` | `openRouterJev` | Select OpenRouter generation and review providers independently. |
| `core/vercel` | `vercelDecisions` | Preserve Vercel decision usage and refusal handling. |
| `mcp` | `AuthenticatedMcpServer`, `AuthenticatedMcpServerOptions`, `McpAuth`, `McpRequestOptions`, `McpServer`, `McpServerOptions`, `createMcpServer` | Publish the same eligible operations through the official protocol server and check the caller again at invocation. |
| `otel` | `openTelemetry` | Forward sampled events through an optional OpenTelemetry integration. |
| `agent_inside` | `Agent`, `Metered`, `ProviderFailure`, `ToolKind`, `tool` | Define the same operations, run a turn, inspect usage and interruptions, and resume on the same thread. Metered failures preserve spent tokens. |
| `agent_inside.providers` | `chat` | Reuse an async Chat Completions function for generation and review. |
| `agent_inside.mcp` | `create_mcp_server` | Expose eligible operations to official MCP clients from Python. |

## Removed from the public surface

| Entry | Named exports | Replacement or owner |
| --- | --- | --- |
| `agent_inside` | `Thread` | Open a conversation with `agent.thread()` or `agent.thread(id=key)`. |
| `core` | `PortableTools` | Use `satisfies Tools` to preserve each definition's input and context. |
| `core/ai-sdk` | `AgentTools` | Use `satisfies NonNullable<AgentOptions['tools']>` for hosted tools and retention callbacks. |
| `core/tools` | `ActionProjection` | Infer the projection from the action's `toModelOutput`. |
| `core/server` | `AgentErrorCode`, `AgentInput`, `AgentOf`, `AgentOptions`, `AgentStorage`, `FinishReason`, `Interrupt`, `RunEvent`, `RunOptions`, `ThreadRunOptions`, `ThreadStore`, `Usage`, `agentError`, `errorMessage`, `memoryThreadStore`, `readAgentRequest` | Attach HTTP handlers, errors, metering and storage to the host. |
| `core/provider` | `ModelCapabilities` | Infer from `defineProvider` or use `NonNullable<ProviderOptions<Id>['capabilities']>[Id]`. |
| `core/cloudflare` | `JevBinding`, `ResponsesBinding` | Use `Parameters<typeof workersJev>[0]` for decisions or `WorkersProviderBinding` for both operations. |
| `core` | `BudgetPolicyStore`, `BudgetStore`, `createBudget`, `memoryBudgetStore`, `monthlyBudget`, `reservedTokens` | The authenticated application reserves and settles balances. Pass the remaining allowance to each run or recovery. |
| `core` | `summarizeRun` | [Display usage](../examples/typescript/usage.mjs) from the existing call records, preserving unknown totals. |
| `core/client` | `agentAccept`, `isEventStream` | The client owns content negotiation and stream detection. |
| `core/structured` | `TokenHold`, `createReservationStore` | The application owns hold expiry and late settlement in its account transaction. |
| `core/structured` | `Outcomes`, `mergeOutcomes`, `modelHistory` | The evaluation runner aggregates generation attempts and verdicts directly from usage. |
| `core/structured` | `ToolCall` | Consume the existing tool call records. |
| `core/tools` | `pageCursor` | Use the paging contract without importing an adapter-specific schema. |
| `core/testing` | `BudgetStoreFactory`, `testBudgetStore` | Test the ledger in the application that owns its transactions. |
| `auth` | `scopeGrant`, `tokenIssueScope` | The host decides who can issue a PAT. Auth validates the requested subset. |
| `core/ai-sdk` | `aiSdkUsage`, `GenerationUsage` | The AI SDK adapter translates provider receipts internally. |
| `core/openrouter` | `openRouterProvider` | Supply a model and `openRouterJev` to the AI SDK `createAgent`. |
| `auth/cloudflare` | `WorkersAuthOptions`, `WorkspaceOptions`, `WorkspaceRecord`, `WorkspaceStore`, `createWorkersOAuthProvider`, `createWorkspaceHandler`, `workersGrant` | The external authorization server owns the OAuth lifecycle. The host owns its approval inbox. |
| `core` | `messageHistory` | Pass dialogue via `prior` or persist a thread for checkpoints. |
| `core/tools` | `ToolKind`, `approvedAction` | Import the enum from Core. Use thread approval or consume a decision at the direct call boundary. |
| `auth/client` | `TokenForm`, `TokenIssueState`, `TokenIssuer`, `WorkspaceApproval`, `WorkspaceClient`, `WorkspaceClientOptions`, `WorkspaceConnection`, `WorkspaceConnections`, `WorkspaceConsent`, `WorkspaceState`, `createWorkspaceClient` | The application owns account management and login lifetime. |
| `auth/mysql` | `MysqlWorkspaceOptions`, `createMysqlWorkspaceStore` | The application owns its storage schema. |
| `core/portable` | `AgentEvent`, `PortableTools`, `ToolPreview`, `ToolServices` | Import the types from Core and use `Tools` for the map. Type-only imports have no runtime cost. |
| `core/access` | `scopeGrant` | The verifier intersects current access and granted scopes. |
| `core/context` | `Checkpoint`, `ReplyClaim`, `Transcript`, `TranscriptMessage`, `createReplySession`, `createTranscriptArchive`, `openTranscript`, `textPage`, `transcriptFormat` | The app owns presentation and pagination. Use thread storage for evidence, prior for selected dialogue and pageToolResult for large results. |
| `core/context/schema` | `storedCheckpoint` | The runtime validates stored thread snapshots. Applications validate their own rows. |
| `core/testing` | `StoreTestOptions`, `ThreadStoreFactory`, `testThreadStore` | Run the [store contract](thread-store.ts) in tests. Production clients do not need it. |

## How to check the decisions

- [Distribution contract](packed-contract.sh) exercises the packed npm entry
  points against the installed wheel. [Shared turns](sdk-contract.mjs) compare
  calls, writes, approvals, recovery and usage with the Workers path. The
  monthly example checks late and duplicate reports with synthetic balances.
  Each host must test its own database isolation and provider reconciliation.
  [Accounting across requests](../docs/architecture.md#account-for-usage-across-requests)
  explains why one response can exceed the allowance.
- [MCP conformance](conformance.test.mjs) and the [Python suite](../sdk/python/tests/test_mcp.py)
  exercise official clients, including changed access. Preserve the
  [Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools),
  [HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)
  and [Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
  contracts independently of optional UI, issuer and database choices.
- [Consumer checks](../scripts/consumer.mjs) install selected packages in isolation.
  The [API check](../scripts/api.mjs) compares public declarations and SDK
  contracts. See [language differences](../docs/sdk-differences.md).
- [Offline evaluation](../eval/README.md) checks behavior on recorded inputs.
  Live model quality and prices require separate measurements.
