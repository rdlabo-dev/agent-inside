# Ask again in Kotlin/JVM

Every `Agent.run` starts a fresh turn. Reuse the agent for the same caller and ask the full question again after checkout.
The [inventory app](../../examples/kotlin/Inventory.kt) does this twice. A later “What about white?” carries no automatic history.
Supply a complete question such as “How many white bottles?” with a model that handles white.

Within a turn the model can request several SKUs in sequence. Use the evidence on the current prompt.
A rejected lookup contributes no stock count.

- During generation, `prompt.required` can name a lookup or a reply such as `ask_user` or `explain_blocker`.
- After an arguments verdict, compare `prompt.rejectedSku` with the user’s request. If the request specifies red and the rejected SKU is white, request red. Never infer the user’s choice from a rejected value.
- Both fields are absent during review. The [correction cases](../../test/fixtures/tool-contract/argument-correction.v1.json) check both directions.

There is no thread store or streaming API here. For persisted history see [Python conversations](../python/conversations.md).

[TypeScript conversations](../typescript/conversations.md)
