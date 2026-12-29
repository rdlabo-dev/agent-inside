import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { type } from 'arktype';

// Direct tools must not initialize Wasm. The first agent loads the same bytes as Workers.
const compile = mock.method(WebAssembly, 'Module');
const { createAgent, tool } = await import('@agent-inside/core');

const stock = tool({
  description: 'Get stock',
  inputSchema: type({ sku: 'string' }),
  outputSchema: type({ quantity: 'number' }),
  execute() {
    const record = { quantity: 2, supplierId: 'supplier-secret' };
    return { quantity: record.quantity };
  },
});
await assert.rejects(stock({ sku: 1 }));
assert.deepEqual(await stock({ sku: 'A' }), { quantity: 2 });
assert.equal(compile.mock.callCount(), 0);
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

// The packed consumer has ArkType but no Zod. Exercise the entire HTTP tool round trip.
const chat = createAgent({
  tools: { stock },
  model: {
    async doGenerate({ prompt, tools }) {
      assert.doesNotMatch(JSON.stringify({ prompt, tools }), /supplierId|supplier-secret/);
      const last = prompt.at(-1);
      if (last.role === 'tool')
        return { content: [{ type: 'text', text: String(last.content[0].output.value.quantity) }] };
      assert.equal(last.content[0].text, 'Stock?');
      return { content: [{ type: 'tool-call', toolName: 'stock', input: '{"sku":"A"}' }] };
    },
  },
});
for (const accept of ['application/json', 'text/event-stream']) {
  const response = await chat.handle(
    new Request('https://example.org/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept },
      body: JSON.stringify({ question: ' Stock? ' }),
    }),
  );
  assert.equal(response.status, 200);
  if (accept === 'application/json') assert.equal((await response.json()).output, '2');
  else assert.match(await response.text(), /event: result\ndata: .*"output":"2"/);
}

assert.equal(compile.mock.callCount(), 1);
const workerWasm = new URL('./turn_bg.wasm', import.meta.resolve('@agent-inside/core'));
assert.deepEqual(Buffer.from(compile.mock.calls[0].arguments[0]), readFileSync(workerWasm));
compile.mock.restore();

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

// A repair may only answer. Even an unsolicited call must not reach input validation.
let validations = 0;
const lookup = tool({
  description: 'Read a balance',
  inputSchema: {
    '~standard': {
      version: 1,
      vendor: 'app',
      jsonSchema: { input: () => ({ type: 'object', properties: {} }) },
      async validate(value) {
        validations++;
        return { value };
      },
    },
  },
  outputSchema: type('number'),
  execute: () => assert.fail('unexpected read'),
});
const repairModel = {
  async doGenerate({ tools }) {
    return {
      content: [tools.length ? { type: 'text', text: '{}' } : { type: 'tool-call', toolName: 'lookup', input: '{}' }],
    };
  },
};
await assert.rejects(
  createAgent({ model: repairModel, tools: { lookup } }).run('Draft', {
    output: stock.outputSchema,
  }),
  Error,
);
assert.equal(validations, 0);
