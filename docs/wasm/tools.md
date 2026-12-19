# Define a lookup (Experimental)

Keep the authenticated shop in the handler. Give the model a closed
JSON Schema with the SKU as its only argument. With `session` and `lookup`
from the [SQLite example](../../sdk/wasm/inventory.mjs), the tool looks like this:

```js
const stock = {
  parameters: {
    type: 'object',
    properties: { sku: { type: 'string' } },
    required: ['sku'],
    additionalProperties: false,
  },
  execute({ sku }) {
    const row = lookup.get(session.shop, sku);
    if (!row) throw new Error('Unknown SKU');
    return row.quantity;
  },
};
```

Pass `tools: { stock }` and `authorize: () => session.canRead` to
[Agent](api.md). Return the literal boolean `true` to grant access.
The agent checks access before exposing the tool, executing it and returning
an answer based on it. Enforce row access in the query as well.

Project results in the handler. There is no `toModelOutput` or pagination
hook. Schemas, model replies and results must be plain JSON. An explicit
`null` survives. Non-finite numbers, undefined, cycles, sparse arrays,
Maps and Dates are rejected.

[TypeScript guide](../typescript/tools.md) · [Wasm overview](../wasm/README.md)
