import { sdkOptions, scenarioAgent as createAgent } from './model-fixture.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tool } from '@agent-inside/core';
import { z } from 'zod';
import { replay } from '../eval/replay.mjs';
import { lockedStore } from '../sdk/typescript/core/test/action-fixture.mjs';

const { scripts, cases } = JSON.parse(readFileSync(new URL('fixtures/tool-contract/turns.v1.json', import.meta.url)));
assert.ok(cases.length && cases.every(c => typeof c.id === 'string' && c.id.trim()));
assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
const inputs = cases.map(({ expected, script, ...input }) => {
  assert.ok(Object.hasOwn(scripts, script), input.id);
  return { ...input, script: scripts[script] };
});
const python = JSON.parse(
  execFileSync('python', ['sdk/python/tests/turn_contract.py'], {
    input: JSON.stringify(inputs),
    encoding: 'utf8',
  }),
);
assert.deepEqual(
  python.map(r => r.id),
  inputs.map(c => c.id),
);
const reports = [new Map(), new Map(), new Map()];
for (const [i, input] of inputs.entries()) {
  const ts = await observe(input);
  const py = python[i].result;
  const expected = cases[i].expected;
  const direct = await observe(input, true);
  for (const result of [ts, py, direct]) {
    if (result.events) result.events = result.events.map(eventName).filter(Boolean);
  }
  assert.deepEqual(py, expected, input.id + ': Python execution diverged');
  assert.deepEqual(ts, expected, input.id + ': shared contract changed');
  // Workers emits the final reply as a built-in tool. Keep its exact event pair
  // under test without equating it with an application dispatch.
  if (input.id === 'repair')
    assert.deepEqual(direct.events.splice(-3, 2), ['tool.started:answer_question', 'tool.completed:answer_question']);
  assert.deepEqual(direct, expected, input.id + ': Workers execution diverged');
  for (const [index, observed] of [ts, py, direct].entries()) reports[index].set(input.id, observed);
  console.log('PASS', input.id);
}

// A host can account for the same workload with each SDK. The request's
// original billing period and attempt ID stay with it across retries.
for (const runs of reports) {
  const december = { available: 100 };
  const january = { available: 100 };
  const pending = new Map();
  let now = Date.UTC(2026, 11, 31, 23, 59, 30);
  function reserve(account, attempt, amount) {
    if (pending.has(attempt) || amount > account.available) return false;
    account.available -= amount;
    pending.set(attempt, { account, amount, expiresAt: now + 60_000 });
    return true;
  }
  function record(attempt, used) {
    const hold = pending.get(attempt);
    if (!hold || used === null) return;
    hold.account.available += hold.amount - used;
    pending.delete(attempt);
  }

  assert.ok(reserve(december, 'booking', 80));
  assert.equal(reserve(december, 'booking', 10), false);
  assert.equal(reserve(december, 'overlap', 21), false);
  reserve(december, 'failed', 1);
  record('failed', runs.get('classification-overrun').tokens);
  assert.equal(december.available, 18);
  now = Date.UTC(2027, 0, 1, 0, 1);
  const overdue = [...pending].filter(([, hold]) => hold.expiresAt <= now);
  assert.deepEqual(
    overdue.map(([attempt]) => attempt),
    ['booking'],
  );
  assert.ok(reserve(january, 'unpriced', 100));
  record('unpriced', runs.get('unmetered').tokens);
  assert.equal(january.available, 0);
  // An expired hold still needs reconciliation. A duplicated late receipt
  // and a replayed confirmation must never charge the next month.
  const [proposal, resume, replay] = runs.get('approve').tokens;
  record('booking', proposal);
  record('booking', proposal);
  assert.equal(resume + replay, 0);
  assert.equal(december.available, 27);
  assert.equal(january.available, 0);
  record('unpriced', 42);
  assert.equal(january.available, 58);
  assert.equal(pending.size, 0);
}

// Compare only the public lifecycle shared by both bindings.
function eventName({ type, stage, name }) {
  if (type.startsWith('stage.') && ['generate', 'review'].includes(stage)) return type + ':' + stage;
  if (type === 'tool.started' || type === 'tool.completed') return type + ':' + name;
  if (type === 'run.started' || type === 'run.completed') return type;
}

async function observe({ id, limits, script, revokeOnReview, storage }, workers = false) {
  const trace = [],
    prompts = [],
    events = [];
  let allowed = true;
  const provider = replay(
    {
      // Charge 67 tokens per generation on every tier, as in the other runners.
      fixedUsage: true,
      unmetered: id === 'unmetered',
      read() {
        trace.push('classify');
        return 'other';
      },
      next({ prompt, input }) {
        const step = script[prompts.length];
        prompts.push(prompt ?? input);
        trace.push('generate');
        assert.ok(step, id);
        return step;
      },
      review(proposal) {
        const call = proposal.calls?.[0];
        trace.push(['review', call?.name ?? 'answer', call?.args ?? {}]);
        if (revokeOnReview) allowed = false;
        return script[prompts.length - 1].verdict ?? 'accept';
      },
    },
    workers,
  );
  const model = workers ? provider : sdkOptions(provider);

  if (id === 'concurrent') {
    const agent = createAgent({ model });
    const turns = await Promise.all(
      [
        ['alice', 100],
        ['alice', 0],
        ['bob', 100],
      ].map(([user, limitTokens]) => agent.run('count', { context: { user }, limits: { tokenBudget: limitTokens } })),
    );
    return {
      statuses: turns.map(t => t.finishReason),
      tokens: turns.map(t => t.usage.totalTokens),
      calls: prompts.length,
    };
  }
  if (limits) {
    const tools =
      id === 'unmetered'
        ? {
            update: tool({
              kind: 'read',
              description: 'Look up an update',
              inputSchema: z.strictObject({ guests: z.int() }),
              execute() {
                trace.push('executed');
              },
            }),
          }
        : {};
    const turn = await createAgent({ model, tools }).run('count', { limits });
    return { status: turn.finishReason, code: turn.errorCode, trace, tokens: turn.usage.totalTokens };
  }
  if (storage) {
    const open = () => createAgent({ model, storage: storage === 'local' ? undefined : lockedStore() });
    const agent = open();
    const thread = agent.thread();
    if (id.startsWith('lifecycle-')) {
      const failed = await thread.run('count', { limits: { tokenBudget: 0 } });
      const reopen = await agent.thread({ id: thread.id }).run('retry');
      const missing = await agent.thread({ id: crypto.randomUUID() }).run('retry');
      const saved = await thread.run('count');
      const other = open();
      const foreign = await other.thread({ id: thread.id }).run('repeat');
      return {
        failed: failed.errorCode,
        reopen: reopen.errorCode,
        missing: missing.errorCode,
        saved: saved.finishReason,
        foreign: foreign.errorCode,
        trace,
        tokens: saved.usage.totalTokens,
      };
    }
    const turn = await thread.run('count', { output: z.object({ count: z.number() }) });
    const next = await agent.thread({ id: thread.id }).runStreamed('repeat').result;
    const history = prompts[1]
      .filter(m => m.role !== 'system')
      .map(m => [m.role, typeof m.content === 'string' ? m.content : m.content.map(c => c.text).join('')]);
    return {
      status: turn.finishReason,
      output: turn.output,
      history,
      reply: next.text,
      trace,
      tokens: [turn.usage.totalTokens, next.usage.totalTokens],
    };
  }
  const inputSchema = z.strictObject({ guests: z.int() });
  if (id === 'default-steps') {
    const tables = tool({
      kind: 'read',
      inputSchema,
      description: 'Find tables',
      execute() {
        trace.push('executed');
      },
    });
    const turn = await createAgent({ model, tools: { tables } }).run('find seats');
    return { status: turn.finishReason, code: turn.errorCode, trace, tokens: turn.usage.totalTokens };
  }
  if (id === 'repair' || id === 'revoked') {
    const tables = tool({
      kind: 'read',
      description: 'Find tables',
      inputSchema,
      enabled() {
        trace.push(['enabled', allowed]);
        return allowed;
      },
      execute({ guests }) {
        trace.push(['tables', guests]);
        return '8 pm';
      },
    });
    const price = tool({
      kind: 'read',
      description: 'Price',
      inputSchema,
      execute({ guests }) {
        trace.push(['price', guests]);
        return 40;
      },
    });
    const tools = id === 'repair' ? { tables, price } : { tables };
    const turn = await createAgent({ model, tools }).run('find seats and price for four', {
      onEvent(event) {
        events.push(event);
      },
    });
    return {
      ...(id === 'repair' ? { reply: turn.text } : {}),
      status: turn.finishReason,
      code: turn.errorCode ?? null,
      trace,
      tokens: turn.usage.totalTokens,
      events,
    };
  }
  const writes = [];
  let price = 1200;
  const update = tool({
    kind: 'action',
    enabled: () => allowed,
    description: 'Change seats',
    inputSchema,
    previewInChat({ guests }) {
      trace.push(['preview', guests]);
      return {
        revision: 'v1',
        summary: 'Change seats',
        changes: { guests: { after: guests }, totalJPY: { after: price } },
      };
    },
    execute({ guests }, { expectedVersion }) {
      trace.push(['execute', guests, expectedVersion]);
      writes.push(guests);
      if (id === 'lost-response') throw Error('connection lost');
      return 'saved';
    },
    reconcile() {
      trace.push('reconcile');
      return writes.length === 1 ? 'completed' : 'unknown';
    },
  });
  const conversations = lockedStore();
  const now = Date.now;
  if (id === 'expiry-during-save') {
    const save = conversations.save;
    conversations.save = async (key, value) => {
      await save(key, value);
      const interrupt = JSON.parse(value).state.interrupt;
      if (interrupt?.state === 'pending') Date.now = () => interrupt.expiresAt;
    };
  }
  const connect = () => createAgent({ model, tools: { update }, storage: conversations, version: '1' });
  const agent = connect();
  const pending = await agent.run('change').finally(() => {
    Date.now = now;
  });
  if (id === 'expiry-during-save')
    return {
      status: pending.finishReason,
      code: pending.errorCode,
      trace,
      tokens: pending.usage.totalTokens,
      calls: pending.usage.calls.map(call => call.tokens),
      interrupted: !!pending.interrupt,
      writes,
    };
  if (revokeOnReview)
    return { status: pending.finishReason, code: pending.errorCode, trace, tokens: pending.usage.totalTokens, writes };
  assert.equal(pending.finishReason, 'interrupted');
  assert.deepEqual(writes, []);
  trace.push('interrupted');
  const tokens = [pending.usage.totalTokens];
  const { interruptId, expiresAt } = pending.interrupt;
  const thread = agent.thread({ id: pending.threadId });
  assert.deepEqual(await thread.pending(), pending.interrupt);
  assert.deepEqual(writes, []);
  if (id === 'revoked-decisions') {
    allowed = false;
    const wrongId = [];
    for (const approved of [true, false]) {
      const result = await thread.resume({ interruptId: crypto.randomUUID(), approved });
      wrongId.push(result.errorCode);
    }
    const approve = await thread.resume({ interruptId, approved: true });
    const decline = await thread.resume({ interruptId, approved: false });
    allowed = true;
    const preserved = (await thread.pending())?.interruptId === interruptId;
    await thread.resume({ interruptId, approved: false });
    allowed = false;
    const replay = await thread.resume({ interruptId, approved: false });
    return {
      wrongId,
      approve: approve.errorCode,
      decline: decline.errorCode,
      preserved,
      replay: replay.errorCode,
      writes,
    };
  }
  if (id === 'changed-price') price = 1500;
  try {
    if (id === 'replace-expired') {
      const reopened = connect().thread({ id: thread.id });
      Date.now = () => expiresAt - 1;
      const before = await reopened.run('hello');
      Date.now = () => expiresAt;
      const next = await reopened.run('hello');
      const stale = await reopened.resume({ interruptId, approved: true });
      tokens.push(before.usage.totalTokens, next.usage.totalTokens, stale.usage.totalTokens);
      return { before: before.errorCode, status: next.finishReason, stale: stale.errorCode, writes, trace, tokens };
    }
    if (id === 'expiry') Date.now = () => expiresAt;
    if (id === 'expiry') assert.equal(await thread.pending(), undefined);
    const turn = await thread.resume({ interruptId, approved: id !== 'decline' }, { limits: { tokenBudget: 0 } });
    tokens.push(turn.usage.totalTokens);
    if (id === 'lost-response') {
      assert.equal(turn.errorCode, 'internal_error');
      assert.deepEqual(await thread.pending(), { status: 'outcome_unknown', interruptId });
      const recovered = await connect()
        .thread({ id: thread.id })
        .resume({ interruptId, approved: true }, { limits: { tokenBudget: 0 } });
      tokens.push(recovered.usage.totalTokens);
      return {
        status: recovered.finishReason,
        actionStatus: recovered.actionStatus,
        text: recovered.text,
        writes,
        trace,
        tokens,
      };
    }
    if (id === 'changed-price')
      return {
        status: turn.finishReason,
        newApproval: turn.interrupt.interruptId !== interruptId,
        price: turn.interrupt.changes.totalJPY.after,
        writes,
        trace,
        tokens,
      };
    if (id === 'expiry')
      return {
        status: turn.finishReason,
        code: turn.errorCode,
        writes,
        trace,
        tokens,
      };
    assert.ok(id === 'approve' || id === 'decline', id);
    assert.equal(await thread.pending(), undefined);
    const replayed = await thread.resume({ interruptId, approved: id !== 'decline' }, { limits: { tokenBudget: 0 } });
    tokens.push(replayed.usage.totalTokens);
    return { status: turn.finishReason, replay: replayed.finishReason, writes, trace, tokens };
  } finally {
    Date.now = now;
  }
}
