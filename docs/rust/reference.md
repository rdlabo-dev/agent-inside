# Rust reference

The [experimental crate](../../sdk/rust/src/lib.rs) exposes these items.
Import them from `agent_inside`.

| Item | Contract |
| --- | --- |
| `Reply` | Alias for `Result<serde_json::Value, &'static str>` |
| `Tool::read(name, argument, read)` | One required string argument. The callback implements `Fn(&str) -> Reply`. |
| `Tool::enabled(check)` | Consumes the tool and returns it with a dynamic `Fn() -> bool` permission check. |
| `Agent::new(model, tools)` | Accepts `FnMut(&str, &serde_json::Value) -> Reply` and an iterable of tools. |
| `Agent::run(&mut self, question)` | Returns `Result<String, &'static str>` for one read-only turn. |
| `Turn::open(steps, catalog_json)` | Takes a `u32` limit and a JSON catalog as `&str`. Returns `Result<Turn, &'static str>`. |
| `Turn::step(&mut self, receipt_json)` | Takes a receipt as `&str`. Returns the next JSON request as `Result<String, &'static str>`. |
| `Turn::close(self)` | Consumes the turn. Dropping it also releases the runtime. |

Use [Agent](api.md) for stock questions. The lower-level turn is for
hosts implementing the private receipt protocol, including
[approval and recovery](confirmation.md). See the
[replay driver](../../sdk/rust/src/bin/replay.rs) for a complete loop.

Compare the [TypeScript reference](../typescript/reference.md).

## TypeScript topic map

The links in the first column open the canonical TypeScript guides.
The second column describes what you can do in this experimental binding.

| TypeScript topic | Rust approach |
| --- | --- |
| [Run options](../typescript/invocation.md) | Use the agent defaults. Only the low-level turn accepts a step limit. |
| [Text and attachments](../typescript/client-input.md) | Pass a text question. There is no attachment input. |
| [Recent messages](../typescript/context.md) | Resolve the selected item in the app before asking a [new question](conversations.md). |
| [Persistent history](../typescript/store-recipes.md) | The app owns chat history. Operation records cannot restore a thread. |
| [Task recovery](../typescript/execution.md) | Only the [raw turn](confirmation.md) exposes operation receipts. |
| [Approval UI](../typescript/headless-ui.md) | Show the preview and collect consent in your UI. No bundled components. |
| [HTTP](../typescript/http.md) | Authenticate in the host. Use a captured closure and an enabled predicate. |
| [Screen actions](../typescript/screen.md) | Keep draft edits in application state. There is no screen adapter. |
| [Structured answers](../typescript/structured.md) | The agent returns text. Use the application lookup for typed data. |
| [Usage and cost](../typescript/usage.md) | Record provider usage in the model transport, including review requests. |
| [Restaurant walkthrough](../typescript/restaurant.md) | Try the local [inventory example](examples.md) for the scoped lookup. |
| [Tool migration](../typescript/tool-migration.md) | Reuse the operation via the [local tool API](tools.md). TypeScript package upgrades apply only to the JS host. |
| [Chat Completions](../typescript/providers/chat-completions.md) | Implement the [model callback](providers/README.md) in the host. |
| [OpenRouter](../typescript/providers/openrouter.md) | Configure routing in your transport. Check support for forced tool selection. |
| [Cloudflare AI](../typescript/providers/cloudflare.md) | Workers bindings require a separate host integration. |
| [Vercel AI Gateway](../typescript/providers/vercel.md) | Keep gateway credentials in your backend. No built-in gateway client. |
