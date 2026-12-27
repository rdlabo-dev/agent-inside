import assert from 'node:assert/strict';
import { AgentError, createAgent, tool } from '@agent-inside/core';
import { z } from 'zod';
import { tables } from './tools.ts';
import cases from './api.json' with { type: 'json' };

const effects = [];
const model = {
  async doGenerate({ prompt, tools }) {
    effects.push('model');
    if (tools?.some(tool => tool.name === 'update') && prompt[1].content[0].text !== 'Hello')
      return { content: [{ type: 'tool-call', toolName: 'update', input: '{"guests":4}' }] };
    return { content: [{ type: 'text', text: tools ? 'echo' : 'accept' }] };
  },
};

function account(rows) {
  return {
    load(id) {
      effects.push('load');
      return rows.get(id);
    },
    save(id, thread) {
      const { version } = thread;
      effects.push('save');
      if ((rows.get(id)?.version ?? 0) !== version) return false;
      rows.set(id, {
        ...thread,
        version: version + 1,
      });
      return true;
    },
  };
}

const update = tool({
  id: 'booking.update',
  enabled: context => !context?.revoked,
  description: 'Change the number of guests',
  inputSchema: z.strictObject({ guests: z.int() }),
  outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
  preview({ guests }) {
    effects.push('preview');
    return { revision: '1', summary: 'Change guests?', changes: { guests } };
  },
  execute({ guests }) {
    effects.push('execute');
    return { status: 'completed', text: `Guests ${guests}` };
  },
});
const chat = createAgent({ model });
const actions = createAgent({ model, tools: { update }, version: '1' });

// Exercise malformed decisions against a real offer. An empty store would mask a missing guard.
const pending = new Map();
const offer = await update({ guests: 3 }, { storage: account(pending) });
const history = new Map();
const first = await chat.run('first', { storage: account(history) });

const original = createAgent({ model, version: '1' });
const requests = new Map();
const { threadId } = await original.run('Change my booking to four guests', { storage: account(requests) });

async function invoke(test) {
  const rows = new Map(test.call === 'direct' ? pending : []);
  const options = Object.fromEntries(
    Object.entries(test.options ?? {}).map(([key, value]) => [key, value === '$offer' ? offer.actionId : value]),
  );
  if (test.storage === 'saved') {
    const row = JSON.parse(history.get(first.threadId).state);
    rows.set(options.threadId, {
      ...history.get(first.threadId),
      state: JSON.stringify({ ...row, id: options.threadId }),
      version: 1,
    });
  }
  const access = test.storage === false ? {} : { storage: account(rows) };
  const input = { ...options, ...access };
  switch (test.call) {
    case 'run': {
      const question = test.question ?? 'hi';
      const result =
        typeof question === 'object' ? await chat.run({ ...question, ...input }) : await chat.run(question, input);
      return { status: result.status, thread: Boolean(result.threadId) };
    }
    case 'skipReview': {
      const agent = createAgent({ model, tools: { update }, version: '1', reviewer: false });
      const answer = await agent.run('Hello', access);
      const proposal = await agent.run('Change to four', access);
      assert.ok(!effects.includes('execute'));
      const decision = await agent.run({ actionId: proposal.actionId, action: 'approve', ...access });
      return {
        answer: answer.output,
        requests: [answer.usage.requests, proposal.usage.requests],
        status: proposal.status,
        guests: proposal.changes.guests,
        decision: decision.status,
        writes: effects.filter(effect => effect === 'execute').length,
      };
    }
    case 'revoke': {
      const context = { revoked: false };
      const store = account(rows);
      const storage = {
        ...store,
        async save(id, thread) {
          const saved = store.save(id, thread);
          if (thread.version + 1 === test.save) context.revoked = true;
          return saved;
        },
      };
      const start = actions.run('Change to four', { context, storage });
      const result =
        test.save === 1
          ? start
          : actions.run({ actionId: (await start).actionId, action: 'approve', context, storage });
      await assert.rejects(result, /Access denied/);
      context.revoked = false;
      const saved = await actions.restore(rows.keys().next().value, { context, storage });
      return { restored: saved.status, writes: effects.filter(e => e === 'execute').length };
    }
    case 'lost': {
      const store = account(rows);
      const unreliable = {
        ...store,
        save(id, thread) {
          const saved = store.save(id, thread);
          if (saved && thread.version === 1) throw new Error('Lost receipt');
          return saved;
        },
      };
      await assert.rejects(actions.run('Change to four', { ...options, storage: unreliable }), /Lost receipt/);
      const saved = await actions.restore(options.newThreadId, access);
      assert.equal(saved.output, 'Guests 4');
      await assert.rejects(actions.run('Change to four', input), { reason: 'thread_conflict' });
      return { status: saved.status, writes: effects.filter(effect => effect === 'execute').length };
    }
    case 'race': {
      const questions = ['Table for four?', 'Table for six?'];
      const results = await Promise.allSettled([
        chat.run(questions[0], input),
        chat.stream(questions[1], input).result,
      ]);
      const id = input.newThreadId;
      const winner = results.findIndex(r => r.status === 'fulfilled');
      assert.equal(results[winner]?.value.threadId, id);
      assert.equal(rows.get(id).version, 1);
      const saved = await chat.restore(id, access);
      assert.equal(saved.history[0].content, questions[winner]);
      effects.length = 0;
      await assert.rejects(chat.run(questions[winner], input), { reason: 'thread_conflict' });
      await assert.rejects(chat.restore(id, { storage: account(new Map()) }), { reason: 'thread_conflict' });
      assert.deepEqual(effects, ['load', 'load']);
      return results.map(r => (r.status === 'fulfilled' ? r.value.status : r.reason.reason)).sort();
    }
    case 'addAction': {
      const storage = account(new Map(requests));
      const request = { threadId, storage };
      const question = 'What did I ask for?';
      const reason = error => error.reason;
      const restore = await actions.restore(threadId, { storage }).catch(reason);
      const run = await actions.run(question, request).catch(reason);
      const reply = actions.stream(question, request);
      const stream = await reply.result.catch(reason);
      assert.deepEqual(await Array.fromAsync(reply.stream), []);
      const immediate = await actions.run(question, { ...request, preview: false }).catch(reason);
      assert.deepEqual(
        effects.filter(effect => effect !== 'load'),
        [],
      );
      const resumed = await original.run(question, request);
      assert.equal(resumed.threadId, threadId);
      return { restore, run, stream, immediate, resumed: resumed.status };
    }
    case 'addRead': {
      const storage = account(new Map(requests));
      const next = createAgent({ model, tools: { tables }, version: '1' });
      const restored = await next.restore(threadId, { storage });
      assert.deepEqual(effects, ['load']);
      const continued = await next.run('What did I ask for?', { threadId, storage });
      assert.equal(continued.threadId, threadId);
      const rollback = await original.restore(threadId, { storage }).catch(error => error.reason);
      return { restored: restored.output, continued: continued.status, rollback };
    }
    case 'decision':
      return actions.run(input);
    case 'direct':
      return update(input);
    case 'propose': {
      const result = await update(test.args, input);
      if (!test.action) return result;
      assert.equal(typeof result.expiresAt, 'number');
      const [actionVersion, thread, id] = result.actionId.split('.');
      assert.equal(thread, result.threadId);
      assert.ok(id);
      const decision = await update({ actionId: result.actionId, action: test.action, ...access });
      const restored = await update.restore(thread, access);
      assert.equal(restored.actionId, result.actionId);
      return {
        status: result.status,
        actionVersion,
        decision: decision.status,
        restored: restored.status,
        previews: effects.filter(e => e === 'preview').length,
        writes: effects.filter(e => e === 'execute').length,
      };
    }
    default:
      assert.fail('Unknown API call: ' + test.call);
  }
}

for (const test of cases) {
  effects.length = 0;
  const { name, expect } = test;
  if (expect === 'validation') {
    await assert.rejects(
      () => invoke(test),
      error => {
        // Blank IDs currently throw a plain Error in conversation().
        if (error.constructor === Error)
          return error.message === 'Cannot reopen thread' && test.options?.threadId?.trim() === '';
        if (test.call === 'propose' && 'approvalTimeoutMs' in (test.options ?? {}))
          return error instanceof TypeError && /approvalTimeoutMs/.test(error.message);
        if (error instanceof z.ZodError) return test.call === 'propose' && error.issues[0].path[0] === 'guests';
        if (test.storage === false && (test.call === 'propose' || test.options?.threadId))
          return error instanceof TypeError && /storage/.test(error.message);
        return error instanceof TypeError;
      },
      name,
    );
  } else if (expect === 'thread_conflict' || expect === 'error') {
    await assert.rejects(
      () => invoke(test),
      error => error instanceof AgentError && error.reason === expect,
      name,
    );
  } else {
    assert.deepEqual(await invoke(test), expect, name);
    continue;
  }
  const rejectBeforeLoad = expect === 'validation' && test.call === 'run';
  assert.deepEqual(rejectBeforeLoad ? effects : effects.filter(effect => effect !== 'load'), [], name);
}
console.log(`TypeScript ${cases.length} API cases passed`);
