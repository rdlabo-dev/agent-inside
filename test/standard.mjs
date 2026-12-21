import assert from 'node:assert/strict';
import { type } from 'arktype';
import { createAgent, tool } from '@agent-inside/core';

const stock = tool({
  description: 'Get stock',
  inputSchema: type({ sku: 'string' }),
  outputSchema: type({ quantity: 'number' }),
  execute: () => ({ quantity: 2 }),
});
await assert.rejects(stock({ sku: 1 }));
assert.deepEqual(await stock({ sku: 'A' }), { quantity: 2 });
const model = {
  async doGenerate({ tools, responseFormat }) {
    assert.equal(tools[0].inputSchema.properties.sku.type, 'string');
    assert.match(tools[0].description, /quantity/);
    assert.equal(responseFormat.schema.properties.quantity.type, 'number');
    return { content: [{ type: 'text', text: '{"quantity":2}' }] };
  },
};
const draft = await createAgent({ model, tools: { stock } }).run('Draft a reorder', { output: stock.outputSchema });
assert.deepEqual(draft.output, { quantity: 2 });

// Validation-only schemas may suspend while the caller loses access.
let active = true;
const read = tool({
  description: 'Read a private balance',
  enabled: () => active,
  inputSchema: {
    '~standard': {
      version: 1,
      vendor: 'app',
      async validate(value) {
        await Promise.resolve();
        active = false;
        return { value };
      },
    },
  },
  outputSchema: type('number'),
  execute: () => assert.fail('read after revocation'),
});
await assert.rejects(read({}), /Access denied/);
