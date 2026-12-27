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
assert.deepEqual(await booking({}, { context, storage: { load: assert.fail, save: assert.fail } }), ['19:00']);
context.allowed = false;
await assert.rejects(booking({}, { context }));
import { createAgent, memoryStorage, tool, VersionConflictError } from '@agent-inside/core';
import { bookingTools } from './booking.ts';
for (const fn of [tables, bookingTools.update]) {
  assert.equal('invoke' in fn, false);
  assert.equal('allowed' in fn, false);
}
// JavaScript callers must supply an output contract before a handler can run.
assert.throws(() => tool({ description: 'Unchecked', inputSchema: z.object({}), execute: () => 1 }), /outputSchema/);
const bad = tool({
  description: 'Invalid response',
  inputSchema: z.object({}),
  outputSchema: z.array(z.string()),
  execute: () => [123],
});
await assert.rejects(bad({}));

// Keep forward references lazy and close only the top-level argument list.
{
  const schema = z
    .looseObject({
      get booking() {
        return booking;
      },
      get child() {
        return schema.optional();
      },
    })
    .describe('Booking details');
  const lookup = tool({
    description: 'Check bookings',
    inputSchema: schema,
    outputSchema: z.unknown(),
    execute: args => args,
  });
  const booking = z.object({ guests: z.int() });
  const args = { booking: { guests: 4 }, child: { booking: { guests: 2 }, note: 'window' } };
  assert.deepEqual(await lookup(args), args);
  await assert.rejects(lookup({ ...args, extra: true }), z.ZodError);
  assert.equal(lookup.inputSchema.description, 'Booking details');
}

// An unknown count must not turn into a booking for the default number of guests.
{
  const guests = z.object({ guests: z.int().default(2) }).describe('Guest count');
  let transforms = 0;
  const writes = [];
  const update = tool({
    id: 'booking.update',
    description: 'Update bookings',
    inputSchema: z
      .object({
        get bookings() {
          return bookings;
        },
      })
      .transform(async value => {
        transforms++;
        return { ...value };
      }),
    outputSchema: z.string(),
    preview: () => assert.fail('Invalid count previewed'),
    execute(args) {
      writes.push(args);
      return 'Updated';
    },
  });
  const bookings = guests.array().optional();
  for (const args of [{ guestCount: 4 }, { bookings: [{ guestCount: 4 }] }]) {
    await assert.rejects(update(args, { preview: false }), z.ZodError);
    await assert.rejects(update(args, { storage: memoryStorage() }), z.ZodError);
  }
  assert.deepEqual(writes, []);
  const before = transforms;
  await update({ bookings: [{}, { guests: 4 }] }, { preview: false });
  assert.deepEqual(writes, [{ bookings: [{ guests: 2 }, { guests: 4 }] }]);
  assert.equal(transforms - before, 1);
  assert.deepEqual(guests.parse({ guestCount: 4 }), { guests: 2 });
  for (const target of ['draft-07', 'draft-2020-12']) {
    const schema = update.inputSchema['~standard'].jsonSchema.input({ target });
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.bookings.items.additionalProperties, false);
    assert.equal(schema.properties.bookings.items.description, 'Guest count');
  }
}

{
  // Stricter validation inside an app's catch must not replace a valid count.
  const writes = [];
  const change = tool({
    id: 'booking.update',
    description: 'Change guest count',
    inputSchema: z.object({ booking: z.object({ guests: z.int() }).catch({ guests: 2 }) }),
    outputSchema: z.string(),
    preview: assert.fail,
    execute({ booking }) {
      writes.push(booking.guests);
      return 'Saved';
    },
  });
  await change({ booking: { guests: 4, note: 'outside' } }, { preview: false });
  assert.deepEqual(writes, [4]);
}

{
  const details = z.looseObject({ counts: z.object({}).catchall(z.int()) });
  const lookup = tool({
    description: 'Read booking details',
    inputSchema: z.object({ details }),
    outputSchema: z.unknown(),
    execute: args => args,
  });
  const input = { details: { counts: { guests: 4 }, note: 'Near window' } };
  assert.deepEqual(await lookup(input), input);
  await assert.rejects(lookup({ details: { counts: { guests: '4' } } }), z.ZodError);
  // The outer argument list has always been closed, even for a loose Zod object.
  for (const inputSchema of [z.looseObject({}), details.shape.counts]) {
    const read = tool({ description: 'Read counts', inputSchema, outputSchema: z.unknown(), execute: args => args });
    await assert.rejects(read({ guestCount: 4 }), z.ZodError);
  }
}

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
  const writes = [];
  const storage = memoryStorage();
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
  const options = { model, tools: bookingTools, version: '1' };
  assert.doesNotThrow(() => createAgent({ ...options, tools: { ...bookingTools, preview_update: tables } }));
  const { update } = bookingTools;
  assert.equal('run' in update, false);
  assert.throws(() => createAgent({ tools: bookingTools, version: '1' }), /model/);
  const access = { context, storage, version: '1' };
  const proposal = draft.output;
  await assert.rejects(createAgent(options).run({ name: 'update', args: proposal }, { context, storage }));
  const start = Date.now();
  const first = await update(proposal, { ...access, approvalTimeoutMs: 60_000 });
  assert.equal(first.status, 'pending');
  assert.equal(first.toolId, 'booking.update');
  assert.ok(!('preview' in first || 'interrupt' in first || 'revision' in first));
  assert.ok(first.expiresAt >= start + 60_000 && first.expiresAt <= Date.now() + 60_000);
  for (const approvalTimeoutMs of [NaN, Infinity, Number.MAX_SAFE_INTEGER])
    await assert.rejects(update(proposal, { ...access, approvalTimeoutMs }), /approvalTimeoutMs/);
  assert.equal((await update.restore(first.threadId, access)).expiresAt, first.expiresAt);
  const events = [];
  const logger = { info: entry => events.push(entry) };
  let selected = storage;
  const choice = {
    actionId: first.actionId,
    action: 'reject',
    ...access,
    logger,
    get storage() {
      return selected;
    },
  };
  const submittedChoice = update(choice);
  choice.action = 'approve';
  selected = { load: assert.fail, save: assert.fail };
  const [declined] = await Promise.all([
    submittedChoice,
    assert.rejects(update({ actionId: first.actionId, action: 'approve', ...access }), Error),
  ]);
  assert.equal(declined.status, 'rejected');
  const nextStart = Date.now();
  const submitted = update(edited, access);
  edited.guests = 4; // The form stays editable while storage is loading.
  const offer = await submitted;
  assert.ok(offer.expiresAt >= nextStart + 900_000 && offer.expiresAt <= Date.now() + 900_000);
  assert.ok(offer.actionId);
  assert.notEqual(offer.actionId, first.actionId);
  await assert.rejects(update({ actionId: first.actionId, action: 'approve', ...access }), Error);
  assert.deepEqual(offer.changes.guests, { before: 2, after: 3 });
  const replacement = tool({
    id: 'booking.other',
    description: 'Different action',
    inputSchema: bookingTools.update.inputSchema,
    outputSchema: bookingTools.update.outputSchema,
    preview: () => assert.fail('Rebound action previewed'),
    execute: () => assert.fail('Rebound action executed'),
  });
  await assert.rejects(replacement({ actionId: offer.actionId, action: 'approve', ...access }), Error);
  const pending = await update.restore(offer.threadId, access);
  assert.deepEqual(pending, offer);
  assert.deepEqual(writes, []);
  const decision = { actionId: pending.actionId, action: 'approve' };
  const other = { ...storage, load: () => undefined, save: () => assert.fail('wrong owner') };
  await assert.rejects(update({ ...decision, context, storage: other }), Error);
  await assert.rejects(update.restore(offer.threadId, { context, storage: other }), Error);
  await assert.rejects(update({ ...decision, reject: pending.actionId, ...access }));
  await assert.rejects(update.restore(offer.threadId), /storage/);
  await assert.rejects(update.restore(offer.threadId, { context }), /storage/);
  await assert.rejects(update({ ...decision, context }));
  assert.throws(() => createAgent({ ...options, storage }));
  const approve = () => update({ ...decision, ...access, logger });
  const attempts = await Promise.allSettled([approve(), approve()]);
  assert.equal(attempts.filter(r => r.status === 'fulfilled' && r.value.status === 'executed').length, 1);
  assert.equal(attempts.find(r => r.status === 'rejected')?.reason.reason, 'thread_conflict');
  assert.equal((await update({ ...decision, ...access })).actionId, offer.actionId);
  assert.equal((await update.restore(offer.threadId, { ...access, logger })).actionId, offer.actionId);
  assert.deepEqual(
    events.map(entry => entry.operation),
    ['reject', 'approve', 'restore'],
  );
  assert.ok(!JSON.stringify(events).includes(offer.actionId));
  await assert.rejects(replacement.restore(offer.threadId, access), Error);
  await assert.rejects(replacement({ ...decision, ...access }), Error);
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
  assert.equal((await bookingTools.update({ guests: 4 }, { context: form, preview: false })).text, 'Saved');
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
  const storage = { load: () => undefined, save: () => assert.fail('Invalid input saved') };
  for (const transformed of [
    new PrivateInput(),
    { [Symbol('guests')]: 4 },
    Object.defineProperty({}, 'guests', { value: 4 }),
    Object.defineProperty({}, 'guests', { enumerable: true, get: () => assert.fail('Getter called') }),
  ]) {
    const opaque = tool({
      ...definition,
      id: 'opaque',
      inputSchema: z.object({}).transform(() => transformed),
    });
    await assert.rejects(opaque({}, { storage, context: { allowed: true } }), /JSON input/);
  }
  assert.throws(() => tool(definition), /id/);
  // A removed preview hook must never turn an action into an executable read.
  const { preview, ...fields } = definition;
  const legacy = { ...fields, id: 'booking.update' };
  // A class method from an older deployment must not silently disable recovery.
  const oldAction = Object.assign(Object.create({ reconcile() {} }), legacy, { preview });
  assert.throws(() => tool(oldAction), /reconcile/);
  assert.throws(() => tool(Object.assign(Object.create({ previewInChat: preview }), legacy)), /previewInChat/);
  assert.throws(() => tool(Object.defineProperty(legacy, 'previewInChat', { value: preview })), /previewInChat/);
  const update = tool({ ...definition, id: 'booking.update' });
  const context = { allowed: true };
  const input = { guests: '4' };
  for (const unknown of [{ preview: 0 }, { hash: undefined }, { typo: false }]) {
    await assert.rejects(update(input, { context, ...unknown }), /option/);
  }
  for (const inherited of [
    {
      get preview() {
        return true;
      },
    },
    { hash: 'old' },
  ]) {
    const options = Object.assign(Object.create(inherited), { context });
    await assert.rejects(update(input, options), /option/);
  }
  await assert.rejects(update({ guests: 4 }, { context }));
  context.allowed = false;
  await assert.rejects(update(input, { context }), /Access denied/);
  assert.deepEqual(writes, []);
  context.allowed = true;
  assert.equal(await update({ guests: ' 4 ' }, { context, preview: false }), '4');
  assert.equal(previews, 0);
  assert.deepEqual(writes, ['4']);
  await assert.rejects(update({ guests: 'bad' }, { context, preview: false }));
  assert.throws(
    () => createAgent({ model: { doGenerate: assert.fail }, tools: { ...bookingTools, alias: bookingTools.update } }),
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
  await assert.rejects(change({}, { context, preview: false }), /Access denied/);
}

{
  const conflict = new VersionConflictError('hidden');
  const receipt = { status: 'version_conflict', private: 'hidden' };
  const update = tool({
    id: 'booking.update',
    description: 'Change guest count',
    inputSchema: z.object({}),
    outputSchema: z.object({ status: z.string(), private: z.string() }),
    preview: () => ({ summary: 'Change?', changes: { guests: 4 }, revision: '1' }),
    async execute(_, { context }) {
      if (context?.stale) throw conflict;
      return receipt;
    },
  });
  assert.deepEqual(await update({}, { preview: false }), receipt);
  await assert.rejects(update({}, { preview: false, context: { stale: true } }), error => error === conflict);
  const storage = memoryStorage();
  const offer = await update({}, { storage });
  const result = await update({ actionId: offer.actionId, action: 'approve', storage });
  assert.equal(result.status, 'executed');
  assert.ok(!JSON.stringify([result, await storage.load(offer.threadId)]).includes('hidden'));
}

{
  const inputSchema = z.object({
    guests: z.int(),
    note: z.string().optional(),
    tags: z.array(z.string().transform(() => undefined)).optional(),
  });
  const update = tool({
    id: 'optional',
    description: 'Change',
    inputSchema,
    outputSchema: z.number(),
    preview: changes => ({ summary: 'Change?', revision: '1', changes }),
    execute: args => args.guests,
  });
  const args = { guests: 4, note: undefined };
  const storage = memoryStorage();
  const offer = await update(args, { storage });
  assert.deepEqual(offer.changes, { guests: 4 });
  await assert.rejects(update({ guests: 4, tags: ['invalid'] }, { storage }), /JSON input/);
}

// JSON would silently replace a non-finite price with null before approval.
for (const price of [NaN, Infinity, -Infinity]) {
  const update = tool({
    id: 'quote',
    description: 'Change price',
    inputSchema: z.object({}),
    outputSchema: z.number(),
    preview: () => ({ summary: 'Change?', revision: '1', changes: { items: [{ price }] } }),
    execute: () => assert.fail('Invalid quote executed'),
  });
  const storage = { ...memoryStorage(), save: () => assert.fail('Invalid quote saved') };
  await assert.rejects(update({}, { storage }), /finite/);
}

{
  const events = [];
  const controller = new AbortController();
  const options = { signal: controller.signal, logger: { debug: event => events.push(event.event) } };
  const read = tool({
    description: 'Read the price',
    inputSchema: z.object({}),
    outputSchema: z.number(),
    execute(_, { signal }) {
      assert.equal(signal, controller.signal);
      return 42;
    },
  });
  assert.equal(await read({}, options), 42);
  let writes = 0;
  const change = tool({
    id: 'change',
    description: 'Update the price',
    inputSchema: z.object({}),
    outputSchema: z.number(),
    preview: () => assert.fail('Unexpected direct preview'),
    execute(_, { signal }) {
      writes++;
      assert.equal(signal, controller.signal);
      return 43;
    },
  });
  assert.equal(await change({}, { ...options, preview: false }), 43);
  assert.deepEqual(events, ['read', 'execute']);
  const immediate = { ...options, preview: false };
  const pending = change({}, immediate);
  controller.abort();
  immediate.signal = new AbortController().signal;
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(change({}, { ...options, preview: false }), { name: 'AbortError' });
  await assert.rejects(read({}, options), { name: 'AbortError' });
  assert.equal(writes, 1);
}

{
  const storage = memoryStorage();
  const day = '2026-12-23';
  const writes = [];
  const signal = new AbortController().signal;
  const reserve = tool({
    id: 'reserve',
    description: 'Reserve a date',
    inputSchema: z.object({ day: z.iso.date().transform(value => new Date(value)) }),
    outputSchema: z.object({ status: z.literal('completed') }),
    preview(input, options) {
      assert.equal(options.signal, signal);
      const date = input.day.toISOString();
      input.day.setUTCDate(1);
      return { revision: date, summary: 'Reserve?', changes: { date } };
    },
    execute(input, { revision, actionId }) {
      writes.push([input.day.toISOString(), revision, actionId]);
      return { status: 'completed' };
    },
  });
  await assert.rejects(reserve({ day }), /storage/);
  const offer = await reserve({ day }, { storage, signal });
  assert.equal(offer.status, 'pending');
  assert.deepEqual(writes, []);
  const done = await reserve({ actionId: offer.actionId, action: 'approve', storage, signal });
  assert.equal(done.status, 'executed');
  const iso = new Date(day).toISOString();
  assert.deepEqual(writes, [[iso, iso, offer.actionId]]);
}

{
  const storage = memoryStorage();
  let quotes = 0,
    writes = 0,
    price = 200;
  const update = tool({
    id: 'booking.update',
    description: 'Update',
    inputSchema: z.object({ guests: z.int() }),
    outputSchema: z.number(),
    preview({ guests }) {
      quotes++;
      return { revision: String(price), summary: 'Update?', changes: { guests, price } };
    },
    execute({ guests }, { revision, actionId }) {
      assert.equal(revision, actionId ? String(price) : undefined);
      writes++;
      return guests;
    },
  });
  const args = { guests: 4 };
  await assert.rejects(update(args), /storage/);
  const first = await update(args, { storage });
  assert.equal(first.changes.price, 200);
  const decision = { actionId: first.actionId, action: 'approve', storage };
  await assert.rejects(update({ actionId: first.actionId, action: 'approve' }, { storage }));
  for (const invalid of [
    { approve: first.actionId, storage },
    Object.defineProperty({ ...decision }, 'actionId', { get: () => assert.fail('getter') }),
    Object.create(decision),
    Object.defineProperty({ ...decision }, 'reject', { value: first.actionId }),
    {
      actionId: first.actionId,
      get action() {
        return assert.fail('getter');
      },
      storage,
    },
  ])
    await assert.rejects(update(invalid), TypeError);
  assert.equal((await update.restore(first.threadId, { storage })).actionId, first.actionId);
  price = 220;
  const second = await update({ actionId: first.actionId, action: 'approve', storage });
  assert.equal(second.changes.price, 220);
  assert.equal(writes, 0);
  const done = await update({ actionId: second.actionId, action: 'approve', storage });
  assert.equal(done.status, 'executed');
  assert.equal(writes, 1);
  const again = await update(args, { storage, preview: true });
  assert.equal((await update({ actionId: again.actionId, action: 'reject', storage })).status, 'rejected');
  assert.equal(await update(args, { preview: false }), 4);
  const inherited = Object.assign(Object.create({ preview: false }), { storage });
  await assert.rejects(update(args, inherited), /Inherited/);
  assert.deepEqual([quotes, writes], [4, 2]);
}

// The position, not the spelling of a business field, distinguishes input from consent.
{
  const vote = tool({
    id: 'vote',
    description: 'Record a vote',
    inputSchema: z.object({ actionId: z.string(), action: z.string() }),
    outputSchema: z.string(),
    preview: changes => ({ revision: '1', summary: 'Vote?', changes }),
    execute: () => assert.fail('Unexpected vote'),
  });
  const storage = memoryStorage();
  const input = { actionId: 'A', action: 'approve' };
  assert.deepEqual((await vote(input, { storage })).changes, input);
}

// Invalid amounts must not be serialized as a legitimate "clear amount" request.
{
  const storage = memoryStorage();
  const adjust = tool({
    id: 'adjust',
    description: 'Set or clear an amount',
    inputSchema: z.object({ amount: z.number().nullable() }),
    outputSchema: z.string(),
    preview: changes => ({ summary: 'Adjust?', revision: '1', changes }),
    execute: () => assert.fail('Unexpected write'),
  });
  for (const amount of [NaN, Infinity, -Infinity]) await assert.rejects(adjust({ amount }, { storage }), /finite/);
  const offer = await adjust({ amount: null }, { storage });
  assert.equal(offer.changes.amount, null);
  // A Python worker could persist an exact integer beyond JS's safe range.
  const row = await storage.load(offer.threadId);
  const legacy = {
    async load() {
      return { ...row, state: row.state.replaceAll('"amount":null', '"amount":9007199254740993') };
    },
    save: assert.fail,
  };
  await assert.rejects(adjust.restore(offer.threadId, { storage: legacy }), { reason: 'thread_conflict' });
  await assert.rejects(adjust({ actionId: offer.actionId, action: 'approve', storage: legacy }), {
    reason: 'thread_conflict',
  });
}
