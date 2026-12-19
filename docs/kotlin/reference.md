# Kotlin/JVM source reference

This experimental SDK is built from a checkout. There is no Maven artifact, Android package or stable JNI ABI.
See [API usage](api.md) for construction and error handling.

| Source                                            | What to inspect                                                                                                                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Contracts.kt](../../sdk/kotlin/src/Contracts.kt) | `Read` registers a function. `Model` returns a `Proposal` (`Lookup` or `Answer`) and reviews lookups. `Prompt`, `Evidence` and `Verdict` describe the callback data. |
| [Agent.kt](../../sdk/kotlin/src/Agent.kt)         | `Agent.run` drives generation, review, access checks and dispatch.                                                                                                   |
| [Wire.kt](../../sdk/kotlin/src/Wire.kt)           | Internal conversion between one runtime step and native values.                                                                                                      |
| [Turn.kt](../../sdk/kotlin/src/Turn.kt)           | `Turn.open`, `step` and `close` manage one native handle through [JNI](../../runtime/jni/Native.kt).                                                                 |

The shared Rust core controls the turn. Receipt compatibility does not imply matching high-level SDK features.
For a broader tool API see [Python](../python/reference.md).

[TypeScript reference](../typescript/reference.md)

## TypeScript topic map

The links in the first column open the canonical TypeScript guides.
The second column describes what you can do in this experimental binding.

| TypeScript topic | Kotlin approach |
| --- | --- |
| [Run options](../typescript/invocation.md) | Use the agent defaults. Only the low-level turn accepts a step limit. |
| [Text and attachments](../typescript/client-input.md) | Pass a text question. There is no attachment input. |
| [Recent messages](../typescript/context.md) | Resolve the selected item in the app before asking a [new question](conversations.md). |
| [Persistent history](../typescript/store-recipes.md) | The app owns chat history. Operation records cannot restore a thread. |
| [Task recovery](../typescript/execution.md) | Only the [raw turn](confirmation.md) exposes operation receipts. |
| [Approval UI](../typescript/headless-ui.md) | Show the preview and collect consent in your UI. No bundled components. |
| [HTTP](../typescript/http.md) | Authenticate in the host. Capture the active shop in the read handler. |
| [Screen actions](../typescript/screen.md) | Keep draft edits in application state. There is no screen adapter. |
| [Structured answers](../typescript/structured.md) | The agent returns text. Use the application lookup for typed data. |
| [Usage and cost](../typescript/usage.md) | Record provider usage in the model transport, including review requests. |
| [Restaurant walkthrough](../typescript/restaurant.md) | Try the local [inventory example](examples.md) for the scoped lookup. |
| [Tool migration](../typescript/tool-migration.md) | Reuse the operation via the [local tool API](tools.md). TypeScript package upgrades apply only to the JS host. |
| [Chat Completions](../typescript/providers/chat-completions.md) | Implement the [model callback](providers/README.md) in the host. |
| [OpenRouter](../typescript/providers/openrouter.md) | Configure routing in your transport. Check support for forced tool selection. |
| [Cloudflare AI](../typescript/providers/cloudflare.md) | Workers bindings require a separate host integration. |
| [Vercel AI Gateway](../typescript/providers/vercel.md) | Keep gateway credentials in your backend. No built-in gateway client. |
