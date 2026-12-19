import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { createAgent, tool } from '@agent-inside/core';
import { ReplyTool } from '../dist/tools/replies.js';
import { bindOperation } from '../dist/tools/define.js';

function choice(choice) {
  return { choice, type: 'choice', confidence: 1 };
}
const models = { routine: 'small', reasoning: 'middle', advanced: 'large' };
const schema = z.strictObject({ day: z.number().int() });
function fixture(steps, verdicts = [], read = 'other') {
  const queries = [];
  const provider = {
    models,
    jev: async ({ questions }) => ({
      tokens: 1,
      cost: 0.001,
      answers: questions.difficulty
        ? { difficulty: choice('routine'), read: choice(read) }
        : { review: choice(verdicts.shift() ?? 'accept') },
    }),
    async transport(query) {
      queries.push(query);
      const [name, args] = steps.shift();
      return { status: 'calls', calls: [{ name, args }], tokens: 2, cost: 0.005 };
    },
  };
  return { queries, provider };
}
function answer(message) {
  return [ReplyTool.Answer, { message }];
}
test('composes multiple read results, keeps evidence private and recalls it on the next turn', async () => {
  const { queries, provider } = fixture([
    ['stock', { day: 1 }],
    ['sales', { day: 1 }],
    answer('seven'),
    answer('previously seven'),
  ]);
  const thread = createAgent({
    model: provider,
    tools: {
      stock: tool({
        kind: 'read',
        description: 'Inventory',
        inputSchema: schema,
        outputSchema: z.object({ bottles: z.number() }),
        execute: () => ({ bottles: 3 }),
      }),
      sales: tool({ kind: 'read', description: 'Sales', inputSchema: schema, execute: () => ({ sold: 4 }) }),
    },
  }).startThread();
  const first = await thread.run('stock and sales?');
  assert.equal(first.text, 'seven');
  assert.deepEqual(
    queries.map(q => q.model),
    ['small', 'small', 'small'],
  );
  const combined = JSON.stringify(queries[2].input);
  assert.ok(combined.includes('sold') && combined.includes('bottles'));
  const prior = await thread.run('what was the basis?');
  assert.equal(prior.text, 'previously seven');
  const history = JSON.stringify(queries[3].input);
  assert.ok(history.includes('pastObservations') && history.includes('sold') && history.includes('bottles'));
});

test('a bad argument stays on the same read, a missing detail asks without executing', async () => {
  const { provider, queries } = fixture(
    [
      ['stock', { day: 1 }],
      ['stock', { day: 2 }],
      [ReplyTool.Ask, { message: 'Which day?', options: [] }],
    ],
    ['arguments', 'clarify', 'accept'],
    'stock',
  );
  const unexpected = () => assert.fail('no read before acceptance');
  const assistant = createAgent({
    model: provider,
    tools: {
      stock: tool({
        kind: 'read',
        description: 'Stock',
        inputSchema: schema,
        outputSchema: z.object({ bottles: z.number() }),
        execute: unexpected,
      }),
      sales: tool({ kind: 'read', description: 'Sales', inputSchema: schema, execute: unexpected }),
    },
  });
  assert.equal((await assistant.run('stock?')).text, 'Which day?');
  assert.deepEqual(
    queries.map(q => q.model),
    ['small', 'small', 'small'],
  );
  assert.deepEqual(
    queries.map(q => q.tools.map(t => t.name)),
    [['stock', 'sales'], ['stock'], [ReplyTool.Ask]],
  );
});

test('a proposal cannot self-confirm and an approved change gets only validated values', async () => {
  const call = { name: 'change', args: { day: 2 } };
  const base = { name: 'change', description: 'Change', inputSchema: schema };
  const proposal = bindOperation({ ...base, kind: 'proposal' });
  assert.equal((await proposal.execute(call)).status, 'proposed');
  let writes = 0;
  function change(approval) {
    return bindOperation({
      ...base,
      kind: 'action',
      approval: approval ? 'not_required' : 'required',
      async preview(args) {
        args.day = 99;
        return { revision: '1', summary: 'Change', changes: {} };
      },
      async execute(args) {
        writes++;
        return args.day;
      },
    });
  }
  assert.equal((await change(false).execute(call)).status, 'confirmation_required');
  assert.equal(await change(true).execute({ ...call, args: { day: 2, approved: true } }), undefined);
  assert.equal(writes, 0);
  assert.equal((await change(true).execute(call)).result, 2);
  assert.equal(writes, 1);
});

test('a missing fact can trigger a second read without offering actions or repeating the first', async () => {
  const { queries, provider } = fixture(
    [['stock', { day: 0 }], ['stock', { day: 1 }], ['sales', { day: 0 }], answer('verified')],
    ['accept', 'lookup', 'accept'],
    'stock',
  );
  let stockReads = 0;
  const result = await createAgent({
    model: provider,
    tools: {
      stock: tool({
        kind: 'read',
        description: 'Stock',
        inputSchema: schema,
        execute() {
          stockReads++;
          return 8;
        },
      }),
      sales: tool({ kind: 'read', description: 'Sales', inputSchema: schema, execute: () => 3 }),
    },
  }).run('available?');
  assert.equal(stockReads, 1);
  assert.equal(result.text, 'verified');
  assert.deepEqual(
    queries[2].tools.map(t => t.name),
    ['stock', 'sales'],
  );
  assert.deepEqual(
    queries.map(q => q.model),
    ['small', 'small', 'small', 'small'],
  );
});

test('the price catalog caches pages and excludes non-tool tariffs and unknown prices', async () => {
  const { catalogRates } = await import('../dist/providers/openrouter/catalog.js');
  let calls = 0;
  const prices = catalogRates({
    async *list() {
      calls++;
      const pricing = { prompt: '0.000001', completion: '0.000002', inputCacheRead: '0' };
      yield {
        result: {
          data: [
            { id: 'small', pricing, supportedParameters: ['tools'] },
            { id: 'chat', pricing, supportedParameters: [] },
          ],
        },
      };
      yield {
        result: {
          data: [{ id: 'middle', pricing: { ...pricing, completion: '-1' }, supportedParameters: ['tools'] }],
        },
      };
    },
  });
  const [a, b] = await Promise.all([prices(), prices()]);
  assert.equal(calls, 1);
  assert.deepEqual({ ...a }, { small: { input: 1, output: 2, cachedInput: 0 } });
  assert.deepEqual(a, b);
});

test('a custom transcript separates UI events, projected evidence and private display text', async () => {
  const { transcriptFormat } = await import('@agent-inside/core/context');
  const tags = { user: 'Q ', assistant: 'A ', events: ['Click '] };
  assert.throws(() => transcriptFormat({ tags: { ...tags, assistant: 'Q answer ' } }), TypeError);
  const chat = transcriptFormat({
    tags,
    maxTextLength: 200,
    metadata: day => ({ day }),
    facts: row => ({ count: row.count }),
  });
  const rows = [
    { id: 'q', speaker: 'user', time: 1, text: 'stock?', channel: 'inbox' },
    { id: 'a', speaker: 'assistant', time: 2, text: 'private', context: 'in stock', replyTo: 'q', count: 2 },
  ];
  assert.deepEqual(
    chat.restore(rows, 'stock?', String, row => row.channel === 'other'),
    [],
  );
  const history = chat.restore(rows, 'stock?', String);
  const packed = chat.pack([...history, 'Click next', 'Q again?']);
  assert.equal(JSON.stringify(packed).includes('private'), false);
  assert.deepEqual(
    packed.observations.map(row => row.origin.id),
    ['q', 'a'],
  );
  const { latest, previousTurn, previousReply, events, replies } = chat.inspect(packed);
  assert.equal(latest, 'again?');
  assert.equal(previousTurn, 1);
  assert.equal(previousReply, replies.get(1));
  for (const intervening of ['Q unrelated', 'A no observation']) {
    const next = chat.inspect({
      ...packed,
      messages: [...packed.messages, intervening, 'Click save', 'Q why?'],
    });
    assert.equal(next.previousReply, undefined);
    assert.deepEqual(next.replies.get(1), previousReply);
  }
  assert.deepEqual(events, [{ event: 'Click next', turn: 2 }]);
  assert.deepEqual([...replies], [[1, { count: 2, origin: { day: '2', time: 2, id: 'a' } }]]);
  assert.equal(chat.parse('Click save'), undefined);
  assert.deepEqual(chat.parse('A verified'), { role: 'assistant', content: 'verified' });
});

test('identity fact projection cannot expose transcript internals and mixed tags keep the latest user message', async () => {
  const { transcriptFormat } = await import('@agent-inside/core/context');
  const chat = transcriptFormat({
    tags: { user: 'U:', assistant: 'A:', events: ['UI:'] },
    maxTextLength: 200,
    metadata: () => ({}),
    facts: row => row,
  });
  const rows = [
    { id: 'q', time: 1, speaker: 'user', text: 'one' },
    {
      id: 'a',
      time: 2,
      speaker: 'assistant',
      text: 'private',
      context: 'public',
      replyTo: 'q',
      count: 3,
      turn: 99,
      origin: { id: 'forged' },
      checkpoint: { through: 'past', summary: 'private' },
    },
  ];
  const packed = chat.pack([...chat.restore(rows, 'second', String), 'second', 'UI:clicked']);
  assert.equal(chat.inspect(packed).latest, 'second');
  assert.deepEqual(packed.messages, ['U:one', 'A:public', 'second', 'UI:clicked']);
  assert.deepEqual(packed.observations[1], { turn: 1, count: 3, origin: { id: 'a', time: 2 } });
  assert.ok(!JSON.stringify(packed).includes('private'));
});

test('a stalled OpenRouter catalog cannot poison subsequent price lookups', async () => {
  const { catalogRates } = await import('../dist/providers/openrouter/catalog.js');
  let calls = 0;
  const prices = catalogRates({
    async *list(_input, { timeoutMs }) {
      assert.equal(timeoutMs, 1000);
      if (++calls === 1) await new Promise(() => {});
      yield {
        result: {
          data: [
            {
              id: 'small',
              pricing: { prompt: '0.000001', completion: '0.000002' },
              supportedParameters: ['tools'],
            },
          ],
        },
      };
    },
  });
  assert.deepEqual(await prices(), {});
  assert.deepEqual((await prices()).small, { input: 1, output: 2 });
  assert.equal(calls, 2);
});

test('projected evidence keeps original dialogue indices and excludes events and private fields', async () => {
  const { transcriptFormat } = await import('@agent-inside/core/context');
  const format = transcriptFormat({
    tags: { user: 'U ', assistant: 'A ', events: ['E '] },
    maxTextLength: 100,
    metadata: () => ({}),
    facts: () => ({}),
  });
  const origin = { id: 'a1', time: 10 };
  const input = {
    messages: ['U count', 'E click', 'A seven', 'U why'],
    observations: [{ turn: 2, origin, secret: 'private' }],
  };
  const seen = [];
  const messages = format.dialogue(input, turn => {
    seen.push(turn);
    return { count: 7 };
  });
  assert.deepEqual(seen, [2]);
  assert.equal(messages.length, 3);
  assert.deepEqual(JSON.parse(messages[1].content), { origin, reply: 'seven', readTurn: 2, count: 7 });
  assert.throws(() => format.dialogue(input, () => ({ readTurn: 0 })), TypeError);
});

test('a successful replacement read ends the read-only repair', async () => {
  const { provider, queries } = fixture(
    [['stock', { day: 0 }], ['sales', { day: 0 }], answer('Seven sold')],
    ['lookup', 'accept', 'accept'],
    'stock',
  );
  const executed = [];
  const agent = createAgent({
    model: provider,
    tools: {
      stock: tool({ kind: 'read', description: 'Stock', inputSchema: schema, execute: () => executed.push('stock') }),
      sales: tool({
        kind: 'read',
        description: 'Sales',
        inputSchema: schema,
        execute() {
          executed.push('sales');
          return 7;
        },
      }),
    },
  });
  const result = await agent.run('How many sold?');
  assert.deepEqual(executed, ['sales']);
  assert.ok(queries[2].tools.some(tool => tool.name === ReplyTool.Answer));
  assert.equal(result.text, 'Seven sold');
});
