// Sequential, in-memory app fixtures. A production store must lock and commit durably.
import assert from 'node:assert/strict';
import { createAgent, tool } from '@agent-inside/core';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { bookingTools } from './booking.ts';

function store() {
  const rows = new Map();
  return {
    withLock: (_, work) => work(),
    load: id => rows.get(id),
    save: (id, data) => rows.set(id, data),
  };
}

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
  const storage = store();
  const options = { storage, context, ephemeral: { time: '19:00', guests } };
  const thread = createAgent({ model, tools: bookingTools, version: '1' });
  const quote = await thread.run('この予約を4名にした場合の合計金額は？変更しないでください。', {
    ...options,
    output: z.strictObject({ totalJPY: z.int() }),
  });
  assert.deepEqual(quote.output, { totalJPY: 20000 });
  assert.equal(quote.actionStatus, undefined);
  const first = await thread.run({ threadId: quote.threadId, question: 'その人数に変更してください。' }, options);
  assert.equal(first.changes.guests.after, 4);
  const old = first.actionId;
  // The guest clicks Edit. Never infer consent or refusal from new text.
  assert.equal((await thread.run({ reject: old }, { context, storage })).actionStatus, 'declined');
  const next = await thread.run({ threadId: quote.threadId, question: 'やっぱり3名に変更してください。' }, options);
  assert.equal(next.changes.guests.after, 3);
  assert.equal((await thread.run({ approve: old }, { context, storage })).finishReason, 'thread_conflict');
  assert.deepEqual(changes, []);
  const key = next.actionId;
  const saved = await thread.run({ approve: key }, { context, storage });
  assert.equal(saved.actionStatus, 'completed');
  assert.equal(saved.actionId, key);
  assert.deepEqual(changes, [key]);
  assert.deepEqual(await bookingTools.booking({}, { context }), { guests: 3, totalJPY: 15000 });
}

const order = tool({
  id: 'order.update',
  description: 'Order more bottles of the selected wine from its supplier. Delivery is separate.',
  inputSchema: z.strictObject({ quantity: z.int().positive() }),
  outputSchema: z.strictObject({ status: z.literal('completed') }),
  enabled: ctx => ctx.buyer,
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
  const storage = store();
  const options = { tools: { order }, version: '1' };
  const shared = createAgent({ ...options, model });
  const offer = await shared.run('これをあと3本発注してください。', {
    context: a,
    storage,
    ephemeral: { wine: a.label },
  });
  assert.equal(offer.changes.ordered, 3);
  const decision = { approve: offer.actionId };

  // A second store has the same label and permissions but a separate storage scope.
  assert.equal((await shared.run(decision, { context: b, storage: store() })).finishReason, 'thread_conflict');
  assert.equal((await shared.run(decision, { context: a, storage })).actionStatus, 'completed');
  assert.equal((await shared.restore(offer.threadId, { context: a, storage })).actionStatus, 'completed');
  assert.deepEqual([...a.orders.values()], [3]);
  assert.equal(b.orders.size, 0);
  assert.equal(a.stock, 2);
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
  assert.equal(result.actionStatus, undefined);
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
      if (String(record.quantity) !== revision) return { status: 'version_conflict' };
      Object.assign(record, { quantity, key: actionId });
      return { status: 'completed' };
    },
  });
  const storage = store();
  const editor = createAgent({ tools: { update }, version: '1' });
  const form = { ...result.output, quantity: 8 };
  const pending = editor.run({ name: 'update', args: form }, { storage });
  form.quantity = 10;
  const offer = await pending;
  assert.equal(offer.changes.quantity.after, 8);
  assert.equal(record.quantity, 7);
  const saved = await editor.run({ approve: offer.actionId }, { storage });
  assert.equal(saved.actionStatus, 'completed');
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
      async doGenerate({ tools }) {
        const part = tools ? parts.shift() : { type: 'text', text: 'accept' };
        assert.ok(part, 'Unexpected generation');
        return { content: [part] };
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
  await draft(live || scripted(text({ quantity: 9 })));
  await draft(live || scripted(text({ quantity: null })), false);
  console.log('App journeys passed', live ? 'live' : 'offline');
}
