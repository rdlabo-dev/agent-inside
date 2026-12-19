# Wasm API index (Experimental)

The [ES module](../../sdk/wasm/agent.mjs) exports three names.

| Export | Host contract |
| --- | --- |
| `initialize(moduleOrPath)` | Await initialization with the matching binary before creating a turn. |
| `Agent` | Construct with `model`, `tools`, optional `authorize` and `maxSteps`. [Run a read](api.md) with `await agent.run(question)`. |
| `Turn` | Call `Turn.open(steps, catalogJSON)`, then `turn.step(receiptJSON)` for each JSON string. Parse the returned string. Call `turn.close()` in `finally`. |

Pass `undefined` for the default step limit, or an unsigned 32-bit integer.
Closing twice is safe. A closed handle rejects further steps. The host owns
[approval and recovery](confirmation.md) when using this interface.

[TypeScript guide](../typescript/reference.md) · [Wasm overview](../wasm/README.md)

## TypeScript topic map

The links in the first column open the canonical TypeScript guides.
The second column describes what you can do in this experimental binding.

| TypeScript topic | Wasm approach |
| --- | --- |
| [Run options](../typescript/invocation.md) | Set `maxSteps` on the agent. |
| [Text and attachments](../typescript/client-input.md) | Pass a text question. There is no attachment input. |
| [Recent messages](../typescript/context.md) | Resolve the selected item in the app before asking a [new question](conversations.md). |
| [Persistent history](../typescript/store-recipes.md) | The app owns chat history. Operation records cannot restore a thread. |
| [Task recovery](../typescript/execution.md) | Only the [raw turn](confirmation.md) exposes operation receipts. |
| [Approval UI](../typescript/headless-ui.md) | Show the preview and collect consent in your UI. No bundled components. |
| [HTTP](../typescript/http.md) | Authenticate in the host. Close over the authenticated session and pass `authorize`. |
| [Screen actions](../typescript/screen.md) | Keep draft edits in application state. There is no screen adapter. |
| [Structured answers](../typescript/structured.md) | The agent returns text. Use the application lookup for typed data. |
| [Usage and cost](../typescript/usage.md) | Record provider usage in the model transport, including review requests. |
| [Restaurant walkthrough](../typescript/restaurant.md) | Try the local [inventory example](examples.md) for the scoped lookup. |
| [Tool migration](../typescript/tool-migration.md) | Reuse the operation via the [local tool API](tools.md). TypeScript package upgrades apply only to the JS host. |
| [Chat Completions](../typescript/providers/chat-completions.md) | Implement the [model callback](providers/README.md) in the host. |
| [OpenRouter](../typescript/providers/openrouter.md) | Configure routing in your transport. Check support for forced tool selection. |
| [Cloudflare AI](../typescript/providers/cloudflare.md) | Workers bindings require a separate host integration. |
| [Vercel AI Gateway](../typescript/providers/vercel.md) | Keep gateway credentials in your backend. No built-in gateway client. |
