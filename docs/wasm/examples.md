# Run the inventory examples (Experimental)

After the [initial build](README.md), run both examples from the repository root.

| Command | What to check |
| --- | --- |
| `node sdk/wasm/example.mjs` | The in-memory lookup returns `12 bottles`. |
| `node sdk/wasm/inventory.mjs` | A sale changes 12 to 11. Revoking membership during review stops a third SQL lookup. |

The [second app](../../sdk/wasm/inventory.mjs) uses Node's experimental
SQLite module and two shops with the same SKU. Neither shop name nor the
other shop's count of 99 should reach the model. Both examples run offline.

For protocol comparisons, see [SDK checks](../../sdk/wasm/README.md#check-the-sdk).

[TypeScript guide](../typescript/examples.md) · [Wasm overview](../wasm/README.md)
