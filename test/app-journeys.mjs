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
  const options = { context, ephemeral: { time: '19:00', guests } };
  const thread = createAgent({ model, tools: bookingTools, version: '1', storage: store() }).thread();
  const quote = await thread.run('この予約を4名にした場合の合計金額は？変更しないでください。', {
    ...options,
    output: z.strictObject({ totalJPY: z.int() }),
  });
  assert.deepEqual(quote.output, { totalJPY: 20000 });
  assert.equal(quote.actionStatus, undefined);
  const first = await thread.run('その人数に変更してください。', options);
  assert.equal(first.interrupt?.changes.guests.after, 4);
  const old = first.actionId;
  // The guest clicks Edit. Never infer consent or refusal from new text.
  assert.equal((await thread.resume({ actionId: old, approved: false }, { context })).actionStatus, 'declined');
  const next = await thread.run('やっぱり3名に変更してください。', options);
  assert.equal(next.interrupt?.changes.guests.after, 3);
  assert.equal((await thread.resume({ actionId: old, approved: true }, { context })).finishReason, 'thread_conflict');
  assert.deepEqual(changes, []);
  const key = next.actionId;
  const saved = await thread.resume({ actionId: key, approved: true }, { context });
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
  reconcile: ({ context, actionId }) => (context.orders.has(actionId) ? 'completed' : 'unknown'),
});

export async function wine(model) {
  const a = { buyer: true, label: '月丘', revision: 'A:1', orders: new Map(), stock: 2 };
  const b = { ...a, revision: 'B:1', orders: new Map() };
  const storage = store();
  const options = { tools: { order }, version: '1' };
  const offer = await createAgent({ ...options, model, storage }).run('これをあと3本発注してください。', {
    context: a,
    ephemeral: { wine: a.label },
  });
  assert.equal(offer.interrupt?.changes.ordered, 3);
  const decision = { actionId: offer.actionId, approved: true };
  const saved = { id: offer.threadId };
  // A second store has the same label and permissions but a separate storage scope.
  const other = createAgent({ ...options, storage: store() }).thread(saved);
  assert.equal((await other.resume(decision, { context: b })).finishReason, 'thread_conflict');
  const original = createAgent({ ...options, storage }).thread(saved);
  assert.equal((await original.resume(decision, { context: a })).actionStatus, 'completed');
  assert.equal((await original.restore({ context: a })).actionStatus, 'completed');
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
    reconcile: ({ actionId }) => (record.key === actionId ? 'completed' : 'unknown'),
  });
  const editor = createAgent({ tools: { update }, storage: store(), version: '1' });
  const form = { ...result.output, quantity: 8 };
  const pending = editor.run({ name: 'update', args: form });
  form.quantity = 10;
  const offer = await pending;
  assert.equal(offer.interrupt.changes.quantity.after, 8);
  assert.equal(record.quantity, 7);
  const saved = await editor.thread({ id: offer.threadId }).resume({ actionId: offer.actionId, approved: true });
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
        call('preview_update', { guests: 4 }),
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
