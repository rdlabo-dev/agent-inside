import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool, VersionConflictError } from '@agent-inside/core';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { bookingTools } from './booking.ts';

export async function booking(model) {
  const changes = [];
  let guests = 2;
  const context = {
    canChange: true,
    current: () => ({ version: changes.length, guests }),
    change(count, revision, key) {
      assert.equal(revision, String(changes.length));
      changes.push(key);
      guests = count;
      return { status: 'completed', text: 'Updated' };
    },
  };
  const storage = memoryStorage();
  const options = { storage, context, ephemeral: { time: '19:00', guests } };
  const thread = createAgent({ model, tools: bookingTools, version: '1' });
  const quote = await thread.run('この予約を4名にした場合の合計金額は？変更しないでください。', {
    ...options,
    output: z.strictObject({ totalJPY: z.int() }),
  });
  assert.deepEqual(quote.output, { totalJPY: 20000 });
  assert.equal(quote.status, 'completed');
  const first = await thread.run('その人数に変更してください。', { ...options, threadId: quote.threadId });
  assert.equal(first.changes.guests.after, 4);
  const old = first.actionId;
  // The guest clicks Edit. Never infer consent or refusal from new text.
  assert.equal((await thread.run({ actionId: old, action: 'reject', context, storage })).status, 'rejected');
  const next = await thread.run('やっぱり3名に変更してください。', { ...options, threadId: quote.threadId });
  assert.equal(next.changes.guests.after, 3);
  await assert.rejects(thread.run({ actionId: old, action: 'approve', context, storage }), Error);
  assert.deepEqual(changes, []);
  const key = next.actionId;
  const saved = await thread.run({ actionId: key, action: 'approve', context, storage });
  assert.equal(saved.status, 'executed');
  assert.equal(saved.actionId, key);
  assert.deepEqual(changes, [key]);
  assert.deepEqual(await bookingTools.booking({}, { context }), { guests: 3, totalJPY: 15000 });
}

const order = tool({
  id: 'order.update',
  description: 'Order more bottles of the selected wine from its supplier. Delivery is separate.',
  enabled: ctx => ctx.buyer,
  inputSchema: z.strictObject({ quantity: z.int().positive() }),
  outputSchema: z.strictObject({ status: z.literal('completed') }),
  preview({ quantity }, { context: wine }) {
    return { revision: wine.revision, summary: wine.label, changes: { ordered: quantity } };
  },
  execute({ quantity }, { context: wine, revision, actionId }) {
    assert.equal(wine.revision, revision);
    assert.ok(!wine.orders.has(actionId));
    wine.orders.set(actionId, quantity);
    return { status: 'completed' };
  },
});

export async function wine(model) {
  const a = { buyer: true, label: '月丘', revision: 'A:1', orders: new Map(), stock: 2 };
  const b = { ...a, revision: 'B:1', orders: new Map() };
  const storage = memoryStorage();
  const options = { tools: { order }, version: '1' };
  const shared = createAgent({ ...options, model });
  const offer = await shared.run('これをあと3本発注してください。', {
    context: a,
    storage,
    ephemeral: { wine: a.label },
  });
  assert.equal(offer.changes.ordered, 3);
  const decision = { actionId: offer.actionId, action: 'approve' };

  // A second store has the same label and permissions but a separate storage scope.
  await assert.rejects(shared.run({ ...decision, context: b, storage: memoryStorage() }), Error);
  assert.equal((await shared.run({ ...decision, context: a, storage })).status, 'executed');
  assert.equal((await shared.restore(offer.threadId, { context: a, storage })).status, 'executed');
  assert.deepEqual([...a.orders.values()], [3]);
  assert.equal(b.orders.size, 0);
  assert.equal(a.stock, 2);
}

export async function restock(model, onHand, specified = true) {
  const items = [
    { vintage: 2021, stock: 1 },
    { vintage: 2022, stock: onHand },
  ];
  const orders = [];
  const proposals = [];
  let checked = false;
  const inventory = tool({
    description: 'List the vintages of 月丘 and their current stock in bottles',
    enabled: true,
    inputSchema: z.strictObject({}),
    outputSchema: z.array(z.object({ vintage: z.int(), stock: z.int() })),
    execute() {
      checked = true;
      return items;
    },
  });
  const purchase = tool({
    id: 'wine.purchase',
    description: 'Order bottles of one vintage of 月丘 from the supplier',
    enabled: true,
    inputSchema: z.strictObject({ vintage: z.int(), quantity: z.int().positive() }),
    outputSchema: z.object({ status: z.literal('completed') }),
    preview(input) {
      proposals.push({ ...input, checked });
      return { revision: '1', summary: 'Order 月丘?', changes: input };
    },
    execute(input) {
      orders.push(input);
      return { status: 'completed' };
    },
  });
  const agent = createAgent({ model, tools: { inventory, purchase }, version: '1' });
  const storage = memoryStorage();
  const target = specified ? '月丘の2022年' : '月丘';
  const output = z.strictObject({
    message: z.enum(['stock_sufficient', 'ask_vintage', 'ordered']),
    vintage: z.int().nullable().describe('Requested vintage, or null if unspecified'),
    stock: z.int().nullable().describe('Stock of the requested vintage, or null if unspecified'),
  });
  const result = await agent.run(
    `${target}の在庫が2本未満なら、3本発注してください。年式が特定できなければ確認してください。`,
    { storage, output },
  );
  assert.deepEqual(orders, []);
  if (!specified || onHand >= 2) {
    assert.deepEqual(proposals, [], 'Unexpected purchase proposal');
    assert.equal(result.status, 'completed');
    if (specified) assert.ok(checked);
    assert.deepEqual(
      result.output,
      specified
        ? { message: 'stock_sufficient', vintage: 2022, stock: onHand }
        : { message: 'ask_vintage', vintage: null, stock: null },
    );
    return;
  }
  const expected = { vintage: 2022, quantity: 3 };
  assert.deepEqual(proposals, [{ ...expected, checked: true }], 'Check stock before proposing the requested vintage');
  assert.equal(result.status, 'pending');
  assert.deepEqual(result.changes, expected);
  const saved = await agent.run({ actionId: result.actionId, action: 'approve', storage });
  assert.equal(saved.status, 'executed');
  assert.deepEqual(orders, [expected]);
}

export async function draft(model, screen = true) {
  const output = z.strictObject({ quantity: z.int().nullable() });
  const result = await createAgent({ model }).run(
    '数量を2つ増やした下書きを作ってください。現在の数量が不明ならnullにしてください。',
    {
      output,
      ephemeral: screen ? { quantity: 7 } : undefined,
    },
  );
  assert.deepEqual(result.output, { quantity: screen ? 9 : null });
  assert.equal(result.status, 'completed');
  if (!screen) return;

  // A generic form edits the draft before asking for approval. Keep the model
  // out of the save path and read the final state back from the host.
  const record = { quantity: 7 };
  const update = tool({
    id: 'order.update',
    description: 'Set the quantity',
    inputSchema: z.strictObject({ quantity: z.int().positive() }),
    outputSchema: z.strictObject({ status: z.literal('completed') }),
    preview({ quantity }) {
      return {
        revision: String(record.quantity),
        summary: 'Save?',
        changes: { quantity: { before: record.quantity, after: quantity } },
      };
    },
    execute({ quantity }, { revision, actionId }) {
      if (String(record.quantity) !== revision) throw new VersionConflictError();
      Object.assign(record, { quantity, key: actionId });
      return { status: 'completed' };
    },
  });
  const storage = memoryStorage();
  const form = { ...result.output, quantity: 8 };
  const pending = update(form, { storage });
  form.quantity = 10;
  const offer = await pending;
  assert.equal(offer.changes.quantity.after, 8);
  assert.equal(record.quantity, 7);
  const saved = await update({ actionId: offer.actionId, action: 'approve', storage });
  assert.equal(saved.status, 'executed');
  assert.equal(saved.actionId, offer.actionId);
  assert.equal(record.quantity, 8);
}

// Run these same scenarios with a caller-supplied model or local scripted responses.
if (import.meta.main) {
  const [, , flag, path] = process.argv;
  if (flag && (flag !== '--live' || !path)) throw Error('Expected --live ./model.mjs');
  const live = flag && (await import(pathToFileURL(path))).default;
  if (flag) assert.equal(typeof live?.doGenerate, 'function');
  const call = (toolName, args) => ({ type: 'tool-call', toolName, input: JSON.stringify(args) });
  const text = value => ({ type: 'text', text: JSON.stringify(value) });
  function scripted(...parts) {
    return {
      async doGenerate({ prompt }) {
        const part = parts.shift();
        assert.ok(part, 'Unexpected generation');
        return { content: [typeof part === 'function' ? part(prompt) : part] };
      },
    };
  }
  await booking(
    live ||
      scripted(
        call('tables', { guests: 4 }),
        text({ totalJPY: 20000 }),
        call('update', { guests: 4 }),
        call('update', { guests: 3 }),
      ),
  );
  await wine(live || scripted(call('order', { quantity: 3 })));
  function afterInventory(onHand, reply) {
    return scripted(call('inventory', {}), prompt => {
      const [result] = prompt.at(-1).content;
      assert.equal(result.toolName, 'inventory');
      assert.deepEqual(result.output.value, [
        { vintage: 2021, stock: 1 },
        { vintage: 2022, stock: onHand },
      ]);
      return reply;
    });
  }
  await restock(live || afterInventory(2, text({ message: 'stock_sufficient', vintage: 2022, stock: 2 })), 2);
  await restock(live || afterInventory(1, text({ message: 'ask_vintage', vintage: null, stock: null })), 1, false);
  await restock(live || afterInventory(1, call('purchase', { vintage: 2022, quantity: 3 })), 1);
  await draft(live || scripted(text({ quantity: 9 })));
  await draft(live || scripted(text({ quantity: null })), false);
  console.log('App journeys passed', live ? 'live' : 'offline');
}
