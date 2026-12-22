import { z } from 'zod';
import assert from 'node:assert/strict';
import { tables, booking, calls } from './tools.ts';
assert.deepEqual(await tables({ guests: 4 }), { times: ['19:00', '20:00'], totalJPY: 20000 });
await assert.rejects(tables({ guests: '4' }), error => {
  assert.ok(error instanceof z.ZodError);
  assert.deepEqual(error.issues[0].path, ['guests']);
  return true;
});
await assert.rejects(tables({ guests: 4, context: {} }));
assert.deepEqual(calls, [4]);
const context = { allowed: true };
assert.deepEqual(await booking({}, { context }), ['19:00']);
context.allowed = false;
await assert.rejects(booking({}, { context }));
import { createAgent, tool } from '@agent-inside/core';
import { bookingTools } from './booking.ts';
// JavaScript callers must supply an output contract before a handler can run.
assert.throws(() => tool({ description: 'Unchecked', inputSchema: z.object({}), execute: () => 1 }), /outputSchema/);
const bad = tool({
  description: 'Invalid response',
  inputSchema: z.object({}),
  outputSchema: z.array(z.string()),
  execute: () => [123],
});
await assert.rejects(bad({}));

// A model fills a form. Only the guest's edited values reach approval.
{
  const model = {
    async doGenerate({ tools, responseFormat }) {
      assert.equal(tools.length, 0);
      assert.ok(responseFormat.schema.properties.guests);
      return { content: [{ type: 'text', text: '{"guests":4}' }] };
    },
  };
  const draft = await createAgent({ model }).run('Add two guests', {
    ephemeral: { guests: 2 },
    output: bookingTools.update.inputSchema,
  });
  assert.deepEqual(draft.output, { guests: 4 });
  const edited = { ...draft.output, guests: 3 };
  const rows = new Map(),
    writes = [];
  const storage = {
    withLock: (_, work) => work(),
    load: id => rows.get(id),
    save: (id, data) => rows.set(id, data),
  };
  const context = {
    canChange: true,
    current: () => ({ version: 1, guests: 2 }),
    change(guests, revision, key) {
      assert.equal(revision, '1');
      assert.equal(key, offer.actionId);
      writes.push(guests);
      return { status: 'completed', text: 'Updated' };
    },
  };
  const options = { tools: bookingTools, storage, version: '1' };
  assert.throws(
    () => createAgent({ ...options, tools: { ...bookingTools, preview_update: tables } }),
    /Duplicate tool name/,
  );
  const submitted = createAgent({ ...options, model: undefined }).run({ name: 'update', args: edited }, { context });
  edited.guests = 4; // The form stays editable while storage is loading.
  const offer = await submitted;
  assert.ok(offer.actionId);
  assert.deepEqual(offer.interrupt.changes.guests, { before: 2, after: 3 });
  const replacement = tool({
    id: 'booking.other',
    description: 'Different action',
    inputSchema: bookingTools.update.inputSchema,
    outputSchema: bookingTools.update.outputSchema,
    previewInChat: () => assert.fail('Rebound action previewed'),
    execute: () => assert.fail('Rebound action executed'),
    reconcile: () => assert.fail('Wrong receipt lookup'),
  });
  const changed = createAgent({ ...options, tools: { ...bookingTools, update: replacement } }).thread({
    id: offer.threadId,
  });
  assert.equal(
    (await changed.resume({ actionId: offer.actionId, approved: true }, { context })).finishReason,
    'thread_conflict',
  );
  const reopened = createAgent(options).thread({ id: offer.threadId });
  const pending = await reopened.restore({ context });
  assert.deepEqual(pending.interrupt, offer.interrupt);
  assert.equal(pending.actionId, offer.actionId);
  assert.deepEqual(writes, []);
  const decision = { actionId: pending.actionId, approved: true };
  for (let click = 0; click < 2; click++) {
    const result = await reopened.resume(decision, { context });
    assert.equal(result.actionStatus, 'completed');
    assert.equal(result.actionId, offer.actionId);
  }
  assert.equal((await reopened.restore({ context })).actionId, offer.actionId);
  assert.deepEqual(writes, [3]);
  const form = {
    ...context,
    approval: { revision: '1', actionId: 'form-42' },
    change(guests, revision, key) {
      assert.equal(revision, '1');
      assert.equal(key, 'form-42');
      writes.push(guests);
      return { status: 'completed', text: 'Saved' };
    },
  };
  const submit = hash => bookingTools.update({ guests: 4 }, { context: form, preview: true, hash });
  const quote = await submit();
  assert.deepEqual(writes, [3]);
  assert.equal((await submit(quote.hash)).text, 'Saved');
  assert.deepEqual(writes, [3, 4]);
}

{
  const writes = [];
  let previews = 0;
  const definition = {
    description: 'Change guests',
    enabled: ctx => ctx.allowed,
    inputSchema: z.object({ guests: z.string().trim() }),
    outputSchema: z.string(),
    preview: changes => ({ summary: 'Change?', changes, revision: String(++previews) }),
    execute({ guests }) {
      writes.push(guests);
      return guests === 'bad' ? 1 : guests;
    },
  };
  class PrivateInput {
    #guests = 4;
    get guests() {
      return this.#guests;
    }
  }
  const opaque = tool({
    ...definition,
    id: 'opaque',
    reconcile: () => 'unknown',
    inputSchema: z.object({}).transform(() => new PrivateInput()),
  });
  await assert.rejects(opaque({}, { context: { allowed: true }, preview: true }), /JSON input/);
  const agent = createAgent({
    tools: { opaque },
    storage: { withLock: (_, work) => work(), load: () => undefined, save: () => assert.fail('Invalid input saved') },
    version: '1',
  });
  await assert.rejects(agent.run({ name: 'opaque', args: {} }, { context: { allowed: true } }), /JSON input/);
  const blank = tool({ ...definition, id: 'blank', preview: () => ({ revision: '1', summary: ' ', changes: {} }) });
  await assert.rejects(blank({ guests: '4' }, { context: { allowed: true }, preview: true }), /preview/);
  assert.throws(() => tool(definition), /id/);
  const update = tool({ ...definition, id: 'booking.update' });
  const context = { allowed: true };
  const input = { guests: '4' };
  const options = { context, preview: true };
  const { preview, hash } = await update({ guests: ' 4 ' }, options);
  assert.deepEqual(preview, { summary: 'Change?', changes: input });
  assert.notEqual((await update({ guests: '5' }, { ...options, hash })).hash, hash);
  assert.notEqual((await tool({ ...definition, id: 'other' })(input, { ...options, hash })).hash, hash);
  await assert.rejects(update(input, { context, hash }));
  await assert.rejects(update({ guests: 4 }, { context }));
  context.allowed = false;
  await assert.rejects(update(input, { ...options, hash }), /Access denied/);
  assert.deepEqual(writes, []);
  context.allowed = true;
  assert.equal(await update(input, { ...options, hash }), '4');
  assert.equal(await update(input, { context }), '4');
  assert.equal(previews, 3);
  assert.deepEqual(writes, ['4', '4']);
  await assert.rejects(update({ guests: 'bad' }, { context }));
  assert.throws(() => createAgent({ model: {}, tools: { update } }), /receipt/);
  assert.throws(
    () => createAgent({ model: {}, tools: { ...bookingTools, alias: bookingTools.update } }),
    /Duplicate tool id/,
  );
}

{
  const context = { allowed: true };
  const change = tool({
    id: 'booking.cancel',
    description: 'Cancel a booking',
    enabled: ctx => ctx.allowed,
    inputSchema: z.object({}).transform(async value => {
      context.allowed = false;
      return value;
    }),
    outputSchema: z.string(),
    preview: () => assert.fail('Access revoked'),
    execute: () => assert.fail('Access revoked'),
  });
  await assert.rejects(change({}, { context }), /Access denied/);
}

{
  const context = {
    canChange: true,
    change: () => ({ status: 'version_conflict', private: 'hidden' }),
    approval: { revision: '1', actionId: 'form-1' },
  };
  assert.deepEqual(await bookingTools.update({ guests: 3 }, { context }), { status: 'not_executed' });
}

{
  const inputSchema = z.object({
    guests: z.int(),
    note: z.string().optional(),
    tags: z.array(z.string().optional()).optional(),
  });
  const update = tool({
    id: 'optional',
    description: 'Change',
    inputSchema,
    outputSchema: z.number(),
    preview: changes => ({ summary: 'Change?', revision: '1', changes }),
    execute: args => args.guests,
    reconcile: () => 'unknown',
  });
  const args = { guests: 4, note: undefined };
  const { hash, preview } = await update(args, { preview: true });
  assert.deepEqual(preview.changes, { guests: 4 });
  assert.equal(await update({ guests: 4 }, { preview: true, hash }), 4);
  const storage = { withLock: (_, work) => work(), load: () => undefined, save() {} };
  const offer = await createAgent({ tools: { update }, storage, version: '1' }).run({ name: 'update', args });
  assert.deepEqual(offer.interrupt.changes, preview.changes);
  await assert.rejects(update({ guests: 4, tags: [undefined] }, { preview: true }), /JSON input/);
}
