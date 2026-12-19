# Connect a model (Experimental)

Supply an async JavaScript callback as `model`. The standalone binding
has no packaged provider adapter. Start with the [scripted callback](../../../sdk/wasm/example.mjs)
and replace its decisions with calls to your model.

| Input | What the callback returns |
| --- | --- |
| `question`, `generate`, `tools`, `evidence` | A proposal such as `{ calls: [{ name: 'stock', args: { sku: 'red' } }] }` or a reply such as `{ text: '12 bottles' }` |
| `question`, `review`, `rubric`, `tools`, `evidence` | A verdict from the rubric, such as `'accept'` |

Use only the supplied tools and evidence. Ordinary text finishes without a
review call. For a correction, honor `generate.required` and use
`generate.rejectedArguments` to identify the mistake. Derive the replacement
from the question or trusted facts. A rejected SKU supplies no evidence.

Keep credentials in the host. A model verdict never grants [human approval](../confirmation.md).

[TypeScript guide](../../typescript/providers/README.md) · [Wasm overview](../../wasm/README.md)
