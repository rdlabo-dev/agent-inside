# Supply a model in Swift

There is no built-in provider client. Start with [the offline model](../../../examples/swift/Inventory.swift).
To use a service, pass synchronous throwing closures for `generate` and `review` to `Agent`.
Keep credentials and transport errors in your adapter.

1. Generate from the question, instructions, offered tool names and visible evidence in [Prompt](../../../sdk/swift/Contracts.swift).
   For the first inventory question return `.lookup("stock", sku: "red")`.
2. Review the proposed lookup against the supplied rubric. Choose only a verdict it offers.
   The available `Verdict` cases are `.accept`, `.retry`, `.arguments`, `.lookup`, `.clarify` and `.blocked`.
3. After dispatch, match each count to `row.name` and `row.sku` before returning `.answer("12 bottles")`.
   The runtime checks ordinary replies locally. There is no second model review for the answer.

The demo accepts every lookup. For an ambiguous “How many bottles?”, ask which SKU is meant before reading stock.
See [correction and clarification](../conversations.md).

[TypeScript providers](../../typescript/providers/README.md)
