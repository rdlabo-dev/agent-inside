# TypeScript API index

Generated from source comments by `npm run api:update`.

[Full @agent-inside/core reference](reference/core/README.md)

## @agent-inside/core

### Values

- `ToolKind` Identifies a read, an action that can change application state, or a proposal for the host to handle.
- `createAgent` Connect a model to optional tools once, then reuse the agent with each caller's context.
- `tool` Declare a portable read, proposal or confirmed action. The map key supplies its name. Register an existing read. Its argument is the object parsed by inputSchema.

### Types

- `Agent` Run individual turns, handle HTTP requests or continue a conversation through a thread.
  - `run` Run a turn with an output schema. Read output only when finishReason is completed. Run one turn and inspect finishReason before displaying the reply or requesting approval.
  - `runStreamed` Start a turn and follow progress while waiting for the validated output or a stop reason. Start a turn immediately and return controls for progress, corrections and cancellation.
  - `handle` Handle a single POST. Pass a server session to remember a conversation. Versioned actions always use storage.
  - `thread` Allocate a handle without saving, or reopen an ID authorized by the application.
- `AgentEvent` A sequenced observation delivered to the host's onEvent callback during a run.
- `PortableAction` An action registered with tool() that retains its input schema and required application context.
- `PortableRead` A read registered with tool() that retains its input schema, result type and required context.
- `RunResult` Show interrupt when present. Only actionStatus of "completed" confirms a write. Use finishReason for the turn itself.
  - `toResponse` Convert the turn result to an HTTP response. Project structured output before returning it in an HTTP response.
- `StreamedRun` A running turn with optional progress events, controls and an independently awaitable result.
  - `toResponse` Consume the events as an HTTP stream. For structured output, serialize only fields the client may see.
  - `steer` Queue a correction for this turn. Returns false if the run can no longer accept changes.
  - `cancel` Request cancellation of pending work. Completed writes remain in effect.
- `Thread` A conversation handle that keeps the same ID across turns.
  - `run` Run a turn with an output schema. Read output only when finishReason is completed. Run one turn and inspect finishReason before displaying the reply or requesting approval.
  - `runStreamed` Start a turn and follow progress while waiting for the validated output or a stop reason. Start a turn immediately and return controls for progress, corrections and cancellation.
  - `pending` Inspect a live approval without running a model or tool. A claimed write may only be reconciled.
  - `resume` Submit the person’s decision for the exact preview shown. Check actionStatus before reporting a change.
- `ToolOperation` A reusable tool definition that receives its name from the key in the application's tool map.
- `ToolPreview` A read-only account of the effects the host can commit at this revision.
- `ToolServices` The combined application context required by every tool in a map.
- `Tools` Reusable tools. Use satisfies Tools to preserve each tool’s service requirements, or Tools<C> for a shared context.

## @agent-inside/core/server

### Values

- `AgentErrorCode` Stable machine-readable codes for assistant failures; clients translate these, not messages.
- `FinishReason` How a run ended. Check for interruption before treating the reply as complete.
- `agentError` Create a JSON error response with the HTTP status for the code and an optional public message.
- `errorMessage` Return the default display message for an agent error code.
- `memoryThreadStore` Keep up to 100 conversations by default, evicting the least recently saved when full.
- `readAgentRequest` Parse a JSON or multipart message and untrusted body fields. Authenticate and limit body size first.

### Types

- `AgentInput` A user message supplied as plain text or an ordered sequence of text and media parts.
- `AgentOf` Infer required services and approval capabilities from the agent options.
  - `run` Run a turn with an output schema. Read output only when finishReason is completed. Run one turn and inspect finishReason before displaying the reply or requesting approval.
  - `run().toResponse` Convert the turn result to an HTTP response. Project structured output before returning it in an HTTP response.
  - `runStreamed` Start a turn and follow progress while waiting for the validated output or a stop reason. Start a turn immediately and return controls for progress, corrections and cancellation.
  - `runStreamed().toResponse` Consume the events as an HTTP stream. For structured output, serialize only fields the client may see.
  - `runStreamed().steer` Queue a correction for this turn. Returns false if the run can no longer accept changes.
  - `runStreamed().cancel` Request cancellation of pending work. Completed writes remain in effect.
  - `handle` Handle a single POST. Pass a server session to remember a conversation. Versioned actions always use storage.
  - `thread` Allocate a handle without saving, or reopen an ID authorized by the application.
  - `thread().run` Run a turn with an output schema. Read output only when finishReason is completed. Run one turn and inspect finishReason before displaying the reply or requesting approval.
  - `thread().runStreamed` Start a turn and follow progress while waiting for the validated output or a stop reason. Start a turn immediately and return controls for progress, corrections and cancellation.
  - `thread().runStreamed().toResponse` Consume the events as an HTTP stream. For structured output, serialize only fields the client may see.
  - `thread().runStreamed().steer` Queue a correction for this turn. Returns false if the run can no longer accept changes.
  - `thread().runStreamed().cancel` Request cancellation of pending work. Completed writes remain in effect.
  - `thread().pending` Inspect a live approval without running a model or tool. A claimed write may only be reconciled.
  - `thread().resume` Submit the person’s decision for the exact preview shown. Check actionStatus before reporting a change.
- `AgentOptions` Configure an AI SDK model or a direct transport with the same application tools.
  - `storage.withLock` Hold a shared, exclusive lock for the entire read, execution and commit. Run work exactly once.
  - `storage.load` Read the saved conversation snapshot if present.
  - `storage.save` Persist the conversation snapshot under its opaque key.
- `AgentStorage` Store conversation history, or enable approvals with a locked store and a contract version.
  - `storage.withLock` Hold a shared, exclusive lock for the entire read, execution and commit. Run work exactly once.
  - `storage.load` Read the saved conversation snapshot if present.
  - `storage.save` Persist the conversation snapshot under its opaque key.
- `Interrupt` Display this preview to the user and return its interruptId with their decision before it expires.
- `RunEvent` A streamed progress update or the final run.completed event carrying the result.
- `RunOptions` Settings for a single turn.
  - `onEvent` Observe events from this turn as they occur.
- `ThreadRunOptions` Settings for one turn on a thread that already holds its ID.
  - `onEvent` Observe events from this turn as they occur.
- `ThreadStore` Persist serialized conversations under the full opaque key. Durable execution also requires an exclusive lock.
  - `withLock` Hold a shared, exclusive lock for the entire read, execution and commit. Run work exactly once.
  - `load` Read the saved conversation snapshot if present.
  - `save` Persist the conversation snapshot under its opaque key.
- `Usage` Calls and charges for the whole run, including review and retries. Incomplete totals are null.

## @agent-inside/core/provider

### Values

- `defineProvider` Connect a model service to the built-in reviewed tool loop.

### Types

- `DecisionProvider` Classification and review decision callback for a provider.
- `DirectProvider` A connection ready to use with the configured model tiers.
  - `decide` Classify requests and review proposed responses.
  - `transport` Send a structured query to the selected model and return its response and usage.
- `Provider` A provider that also ships default model ids per tier.
  - `decide` Classify requests and review proposed responses.
  - `transport` Send a structured query to the selected model and return its response and usage.
- `ProviderOptions` Model identifiers, capabilities and callbacks for a direct provider.
  - `generate` Send a structured query to the selected model and return its response and usage.
- `StructuredTransport` Send one model request and report its answer, tool calls or unavailability along with token usage.

## @agent-inside/core/client

### Values

- `AgentClientError` Report an unsuccessful agent request to the caller.
  - `static fromResponse` Build an error from an HTTP status and a parsed or raw response body.
- `createAgentClient` Create an HTTP client for an agent endpoint.
- `createReplyDecoder` Decode streamed reply events incrementally.
  - `feed` Append the next chunk of a server-sent event stream.
  - `cumulative` Supply all response text received so far and decode only the new suffix.
  - `finish` Close the decoder and validate the final reply, optionally supplied as a JSON body.

### Types

- `AgentClient` Send requests to an agent endpoint and receive its replies.
  - `send` Send a message or an explicit decision for the displayed preview. Pass a File or Blob directly. Supply mediaType for raw bytes or files without a MIME type. See the [attachment guide](https://github.com/rdlabo-dev/agent-inside/blob/main/docs/typescript/client-input.md).
- `ClientResult` Validated business data or a control message, never both.

## @agent-inside/core/cloudflare

### Values

- `workersJev` Jev decision function backed by the Workers AI gateway.
- `workersProvider` Structured provider (Jev + Responses transport) backed by Workers bindings.

### Types

- `DirectProvider` A connection ready to use with the configured model tiers.
  - `decide` Classify requests and review proposed responses.
  - `transport` Send a structured query to the selected model and return its response and usage.
- `WorkersProviderBinding` Workers AI binding supporting both decisions and generation.
  - `run` Run the selected model through the configured gateway.
- `WorkersProviderOptions` Request overrides and the default generation output limit.
  - `settings` Per-model settings cannot exceed an explicit shared output cap.

## @agent-inside/core/tools

### Values

- `bindTools` Call tools by name or pass the same map to an agent or MCP server. Omit context when the tool needs no services. Set preview to require a matching hash on direct action calls only.
- `pageToolResult` Call with a freshly authorized JSON result. A cursor identifies content, never access.

### Types

- `BoundTools` Named application calls that can also be passed to chat and MCP. Each key keeps its original tool name. Call reads directly and use an action's preview when available.
- `ToolContext` Private application services, call ID and optional cancellation and progress channels for one invocation.
  - `progress` Optional screen progress channel. Use only display-safe stage and detail values.

## @agent-inside/core/ai-sdk

### Values

- `decisions` Use an existing structured-output model for routing and review without a separate Decisions API.

## @agent-inside/core/openrouter

### Values

- `openRouterJev` Use OpenRouter for Jev decisions.

## @agent-inside/core/vercel

### Values

- `vercelDecisions` Classify and review through the Vercel Gateway Decisions API.

[Full @agent-inside/auth reference](reference/auth/README.md)

## @agent-inside/auth

### Values

- `createAuth` OAuth discovery and personal tokens are exposed only when configured.
  - `authenticate` Check credentials and resolve access for this request.
  - `authenticate().challenge` Challenge a disclosable operation that needs additional OAuth consent.
  - `authenticate().consumeApproval` Match this principal's exact, unexpired approval once and return its business idempotency key.
  - `metadata` Return the protected resource metadata response.
  - `tokens.issue` Issue a personal token within the current grant and selected resources.
  - `tokens.list` List personal tokens for this principal and resource.
  - `tokens.revoke` Remove a token only when it belongs to this principal and resource.

### Types

- `Access` Resolve current access once per request. Supplying resourceIds requires an explicit selection.
  - `context` Bind application services only after narrowing the grant. Return null to deny.
  - `stepUp` Only identify operations this member may discover and obtain through additional OAuth consent.
  - `consumeApproval` Use an existing approval journal. Core still requires confirmation when no approval is available.
- `AuthOptions` Configures an HTTPS resource with a personal token store, an OAuth verifier, or both.
  - `authorize` Return null when the membership is revoked.
  - `authorize().context` Bind application services only after narrowing the grant. Return null to deny.
  - `authorize().stepUp` Only identify operations this member may discover and obtain through additional OAuth consent.
  - `authorize().consumeApproval` Use an existing approval journal. Core still requires confirmation when no approval is available.
  - `storage.get` Look up a personal token by ID.
  - `storage.put` Persist the personal token record.
  - `storage.delete` Revoke a personal token by ID.
  - `storage.list` List the personal tokens belonging to this principal.
  - `oauth.verify` Use the issuer SDK to validate signature, issuer, expiration and resource.
- `Grant` Access shared by the current membership and this credential.
- `Identity` Snapshot taken by the issuer at consent.
- `OAuthVerifier` Verifies OAuth bearer tokens for the requested resource and returns the identity recorded at consent.
  - `verify` Use the issuer SDK to validate signature, issuer, expiration and resource.
- `PersonalToken` Stored credential metadata, including the owning resource.
- `Principal` Verified user and stable, application-defined identity fields. Supply identifiers only.
- `ResourceAuth` Resolve bearer credentials to a current tool context or an HTTP denial. Pass this verifier to createMcpServer. Change accessVersion whenever effective access changes.
  - `authenticate` Check credentials and resolve access for this request.
  - `authenticate().challenge` Challenge a disclosable operation that needs additional OAuth consent.
  - `authenticate().consumeApproval` Match this principal's exact, unexpired approval once and return its business idempotency key.
- `TokenInput` Requests a personal token for one principal with a nonempty scope set.
- `TokenStore` Persists personal tokens by digest and lists credentials for the specified principal.
  - `get` Look up a personal token by ID.
  - `put` Persist the personal token record.
  - `delete` Revoke a personal token by ID.
  - `list` List the personal tokens belonging to this principal.

## @agent-inside/auth/cloudflare

### Values

- `cloudflare` Verify OAuth tokens through a private Cloudflare Service Binding. Pass the result to createAuth as oauth. Store credentialVersion, selected principal identifiers and resourceIds in props at consent.
  - `verify` Use the issuer SDK to validate signature, issuer, expiration and resource.

[Full @agent-inside/mcp reference](reference/mcp/README.md)

## @agent-inside/mcp

### Values

- `createMcpServer` Serves portable tools over HTTP using the supplied bearer authenticator. Serves portable tools with host-provided access over HTTP or an existing MCP SDK transport.

### Types

- `AuthenticatedMcpServer` Handles HTTP requests using the configured bearer authenticator to determine tool access.
  - `handle` Authenticate and handle an MCP request.
- `AuthenticatedMcpServerOptions` Configures an HTTP MCP server with an authenticator that resolves access from each request.
  - `sdk` Build a fresh official McpServer for each authorized HTTP request.
  - `sdk().server.getCapabilities` Read the capabilities advertised by the connected server.
  - `sdk().close` Release the SDK server after the request completes.
  - `auth.authenticate` Check credentials and resolve access for this request.
  - `auth.authenticate().challenge` Challenge a disclosable operation that needs additional OAuth consent.
  - `auth.authenticate().consumeApproval` Match this principal's exact, unexpired approval once and return its business idempotency key.
- `McpAuth` Resolve bearer credentials to a current tool context or an HTTP denial. Pass this verifier to createMcpServer. Change accessVersion whenever effective access changes.
  - `authenticate` Check credentials and resolve access for this request.
  - `authenticate().challenge` Challenge a disclosable operation that needs additional OAuth consent.
  - `authenticate().consumeApproval` Match this principal's exact, unexpired approval once and return its business idempotency key.
- `McpRequestOptions` Supplies trusted tool context and approval handling. Omit consumeApproval to hide actions.
  - `challenge` Challenge a disclosable operation that needs additional OAuth consent.
  - `consumeApproval` Match this principal's exact, unexpired approval once and return its business idempotency key.
- `McpServer` Handles requests or registers tools on a fresh SDK server using access supplied by the host.
  - `register` Attach to a fresh official McpServer before connecting an SDK transport.
  - `register().server.getCapabilities` Read the capabilities advertised by the connected server.
  - `register().close` Release the SDK server after the request completes.
  - `handle` Handle an MCP request with caller-provided access.
- `McpServerOptions` Configures portable tools for a host that supplies trusted access on each request or SDK registration.
  - `sdk` Build a fresh official McpServer for each authorized HTTP request.
  - `sdk().server.getCapabilities` Read the capabilities advertised by the connected server.
  - `sdk().close` Release the SDK server after the request completes.

[Full @agent-inside/otel reference](reference/otel/README.md)

## @agent-inside/otel

### Values

- `openTelemetry` Creates an `onEvent` listener for `agent.run` and `agent.runStreamed` that records spans with token counts and standard duration metrics.
