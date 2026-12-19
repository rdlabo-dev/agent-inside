# Supply a model in Kotlin/JVM

There is no built-in provider client. Start with [the offline model](../../../examples/kotlin/Inventory.kt).
To use a service, implement the synchronous `Model.generate` and `Model.review` methods.
Keep credentials and transport errors in your adapter.

1. Generate from the question, instructions, offered tool names and visible evidence in [Prompt](../../../sdk/kotlin/src/Contracts.kt).
   For the first inventory question return `Lookup("stock", "red")`.
2. Review the proposed lookup against the supplied rubric. Choose only a verdict it offers.
   The available `Verdict` cases are `Accept`, `Retry`, `Arguments`, `Lookup`, `Clarify` and `Blocked`.
3. After dispatch, match each count to `row.call.name` and `row.call.sku` before returning `Answer("12 bottles")`.
   The runtime checks ordinary replies locally. There is no second model review for the answer.

The demo accepts every lookup. For an ambiguous “How many bottles?”, ask which SKU is meant before reading stock.
See [correction and clarification](../conversations.md).

[TypeScript providers](../../typescript/providers/README.md)
