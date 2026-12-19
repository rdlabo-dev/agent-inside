# Ask another question in Rust

Reuse the agent for the same authorized shop and pass a complete question
to each `run`. Each run starts a new turn with fresh evidence. A callback
can still retain application state across runs.

In the [inventory example](../../sdk/rust/examples/inventory.rs), checkout
changes red stock from 12 to 11. Asking again returns 11 because the
second run queries the inventory. Reusing the first answer as context
would risk reporting a stale quantity.

Rust has no thread store or conversation history API. For “What about
white?”, supply the intended product and operation from authorized context
or ask for clarification. Rebuild the agent when the authenticated shop
changes so a captured lookup cannot keep using the old shop.

See [TypeScript conversations](../typescript/conversations.md) for managed threads.
