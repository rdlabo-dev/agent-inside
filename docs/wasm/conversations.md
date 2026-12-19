# Ask about stock again (Experimental)

Each `agent.run(question)` starts a fresh turn. Reuse the agent for the same
shop and ask the full question again after checkout. The [SQLite example](examples.md)
should return 12 bottles and then 11.

A follow-up such as “And white?” has no saved SKU or history. Ask for
clarification or pass an explicit question grounded in your app's current
selection. Discard that selection on an account change. For stored threads
use the [TypeScript conversation API](../typescript/conversations.md).

A [write journal](confirmation.md) records an operation, not conversation history.

[TypeScript guide](../typescript/conversations.md) · [Wasm overview](../wasm/README.md)
