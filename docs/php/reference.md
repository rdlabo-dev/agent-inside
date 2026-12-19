# PHP reference

The Composer package uses the `AgentInside` namespace.

| Entry point | Purpose |
| --- | --- |
| [Agent](../../sdk/php/src/Agent.php) | `new Agent($model, $tools, $contractVersion = null, $authorize = null, $maxSteps = null)` |
| `Agent::run` | `run(string $question, ?Journal $journal = null, ?stdClass $approved = null): string` |
| [Tool](../../sdk/php/src/Tool.php) | `Tool::read($execute, $name = null, $description = '')` and `Tool::action($execute, $preview, $name, $description = '')` |
| [ChatCompletions](../../sdk/php/src/ChatCompletions.php) | `new ChatCompletions($model, $post, $reviewer = null)` |
| [Journal](../../sdk/php/src/Journal.php) | Implement `operation`, `load`, `replace` and `reconcile` in the host. |
| [TurnStopped](../../sdk/php/src/TurnStopped.php) | Read the reason from `getMessage()` and the optional record from `$pending`. |

Streaming, MCP serving, conversation history, budgets and standalone proposal
tools are outside this binding.

## API coverage

Compare the [TypeScript](../typescript/reference.md) and
[Python](../python/reference.md) APIs before porting a workflow.

| Operation | Experimental PHP | TypeScript | Python |
| --- | --- | --- | --- |
| Run a lookup | `(new Agent(...))->run($question)` returns text | `createAgent(...).run(...)` | `Agent(...).run(...)` |
| Define inputs | Named callable or `Tool::read` with scalar parameters | Standard Schema | Typed Python parameters |
| Check access | Agent-level `authorize` receives the tool name | Tool-level `enabled` | Tool-level `enabled` |
| Restrict results | Return only public fields from the callable | `toModelOutput`, `paginate` | `to_model_output`, `paginate` |
| Resume a write | Catch `TurnStopped`, store via `Journal`, pass the approved record to `run` | `resume` with an interrupt | `resume` with an interrupt |
| Stream a turn | Synchronous only | `runStreamed` | `run_streamed` |

[Turn](../../sdk/php/src/Turn.php) exposes the native protocol through `Turn::open($steps, $catalogJson)`,
`step($receiptJson)` and `close()`.

A raw turn has one owner. Send the catalog once, then one JSON receipt per step.
Close it in a finally block. A raw client must enforce authorization, preserve
claims and supply authenticated facts independently of model output.

## TypeScript topic map

The links in the first column open the canonical TypeScript guides.
The second column describes what you can do in this experimental binding.

| TypeScript topic | PHP approach |
| --- | --- |
| [Run options](../typescript/invocation.md) | Pass `maxSteps` to the agent constructor. |
| [Text and attachments](../typescript/client-input.md) | Pass a text question. There is no attachment input. |
| [Recent messages](../typescript/context.md) | Resolve the selected item in the app before asking a [new question](conversations.md). |
| [Persistent history](../typescript/store-recipes.md) | The app owns chat history. Operation records cannot restore a thread. |
| [Task recovery](../typescript/execution.md) | Use the application journal and [resume the operation](confirmation.md). |
| [Approval UI](../typescript/headless-ui.md) | Show the preview and collect consent in your UI. No bundled components. |
| [HTTP](../typescript/http.md) | Authenticate in the host. Bind the shop in the callable and supply `authorize`. |
| [Screen actions](../typescript/screen.md) | Keep draft edits in application state. There is no screen adapter. |
| [Structured answers](../typescript/structured.md) | The agent returns text. Use the application lookup for typed data. |
| [Usage and cost](../typescript/usage.md) | Record provider usage in the model transport, including review requests. |
| [Restaurant walkthrough](../typescript/restaurant.md) | Try the local [inventory example](examples.md) for the scoped lookup. |
| [Tool migration](../typescript/tool-migration.md) | Reuse the operation via the [local tool API](tools.md). TypeScript package upgrades apply only to the JS host. |
| [Chat Completions](../typescript/providers/chat-completions.md) | Use the [Chat Completions adapter](providers/README.md) with a compatible endpoint. |
| [OpenRouter](../typescript/providers/openrouter.md) | Configure routing in your transport. Check support for forced tool selection. |
| [Cloudflare AI](../typescript/providers/cloudflare.md) | Workers bindings require a separate host integration. |
| [Vercel AI Gateway](../typescript/providers/vercel.md) | Keep gateway credentials in your backend. No built-in gateway client. |
