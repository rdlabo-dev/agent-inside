import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createAgent, tool } from '@agent-inside/core';
import { aiSdk } from '@agent-inside/core/ai-sdk';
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
for (const [i, input] of inputs.entries()) {
  const ts = await observe(input);
  const py = python[i].result;
  const expected = cases[i].expected;
  const direct = await observe(input, true);
  for (const result of [ts, py, direct]) {
    if (result.events) result.events = result.events.map(eventName).filter(Boolean);
  }
  assert.deepEqual(py, ts, input.id + ': SDK execution diverged');
  assert.deepEqual(ts, expected, input.id + ': shared contract changed');
  // Workers emits the final reply as a built-in tool. Keep its exact event pair
  // under test without equating it with an application dispatch.
  if (input.id === 'repair')
    assert.deepEqual(direct.events.splice(-3, 2), ['tool.started:answer_question', 'tool.completed:answer_question']);
  assert.deepEqual(direct, expected, input.id + ': Workers execution diverged');
  console.log('PASS', input.id);
}

// Compare only the public lifecycle shared by both bindings.
function eventName({ type, stage, name }) {
  if (type.startsWith('stage.') && ['generate', 'review'].includes(stage)) return type + ':' + stage;
  if (type === 'tool.started' || type === 'tool.completed') return type + ':' + name;
  if (type === 'run.started' || type === 'run.completed') return type;
}

async function observe({ id, limits, budget, script, revokeOnReview }, workers = false) {
  const trace = [],
    prompts = [],
    events = [];
  let allowed = true;
  const provider = replay(
    {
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
  const model = workers ? provider : aiSdk(provider);
  const scope = ['owner'];
  if (limits || budget) {
    const turn = await createAgent({ model }).run('count', { limits, budget });
    return { status: turn.finishReason, code: turn.errorCode, trace, tokens: turn.usage.totalTokens };
  }
  if (id === 'typed') {
    const agent = createAgent({ model }).threads({ conversations: lockedStore() });
    const thread = agent.thread({ scope });
    const turn = await thread.run('count', { output: z.object({ count: z.number() }) });
    const next = await agent.thread({ scope, id: thread.id }).run('repeat');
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
  const update = tool({
    kind: 'action',
    enabled: () => allowed,
    description: 'Change seats',
    inputSchema,
    preview({ guests }) {
      trace.push(['preview', guests]);
      return { revision: 'v1', summary: 'Change seats', changes: { guests: { after: guests } } };
    },
    execute({ guests }, { expectedVersion }) {
      trace.push(['execute', guests, expectedVersion]);
      writes.push(guests);
      return 'saved';
    },
  });
  const thread = createAgent({ model, tools: { update } })
    .threads({ conversations: lockedStore() }, { version: '1', checkpoints: true })
    .thread({ scope });
  const pending = await thread.run('change');
  if (revokeOnReview)
    return { status: pending.finishReason, code: pending.errorCode, trace, tokens: pending.usage.totalTokens, writes };
  assert.equal(pending.finishReason, 'interrupted');
  assert.deepEqual(writes, []);
  trace.push('interrupted');
  const tokens = [pending.usage.totalTokens];
  const { interruptId, expiresAt } = pending.interrupt;
  if (id === 'discard') assert.equal(await thread.discard(pending.runId), true);
  const now = Date.now;
  try {
    if (id === 'expiry') Date.now = () => expiresAt;
    const turn = await thread.resume({ interruptId, approved: id !== 'decline' });
    if (id === 'discard' || id === 'expiry')
      return {
        rejected: turn.errorCode === (id === 'discard' ? 'invalid_request' : 'thread_conflict'),
        writes,
        trace,
        tokens,
      };
    assert.ok(id === 'approve' || id === 'decline', id);
    tokens.push(turn.usage.totalTokens);
    return { status: turn.finishReason, writes, trace, tokens };
  } finally {
    Date.now = now;
  }
}
