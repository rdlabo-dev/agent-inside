import assert from 'node:assert/strict';
import { z } from 'zod';
import { AgentError, createAgent, memoryStorage, tool } from '@agent-inside/core';
import review from './plugin-stream.json' with { type: 'json' };
import failures from './stream-failures.json' with { type: 'json' };
import { capture } from './turn.mjs';
import { tables, calls } from './tools.ts';

function readTables() {
  return tool({
    description: 'List open tables for the party size',
    inputSchema: z.object({ guests: z.number().int().positive() }),
    outputSchema: z.array(z.string()),
    execute: () => ['19:00', '20:00'],
  });
}

function streamFrom(parts, onRead) {
  return new ReadableStream({
    async start(controller) {
      for (const part of parts) {
        if (onRead) await onRead(part);
        controller.enqueue(part);
      }
      controller.close();
    },
  });
}

function scriptedStream(steps, { onCall } = {}) {
  const queue = [...steps];
  return {
    async doGenerate(options) {
      onCall?.('doGenerate', options);
      const next = queue.shift();
      assert.equal(typeof next?.text, 'string', 'Unexpected model call');
      return {
        content: [{ type: 'text', text: next.text }],
        finishReason: { unified: 'stop' },
        usage: { inputTokens: { total: 5 }, outputTokens: { total: 5 } },
      };
    },
    async doStream(options) {
      onCall?.('doStream', options);
      const next = queue.shift();
      if (!next) throw new Error('Unexpected stream call');
      if (typeof next === 'function') return next(options);
      return { stream: streamFrom(next.parts) };
    },
  };
}

function parseSse(body) {
  return body
    .trim()
    .split('\n\n')
    .filter(Boolean)
    .map(frame => {
      const lines = frame.split('\n');
      const event = lines.find(l => l.startsWith('event: '))?.slice(7);
      const data = JSON.parse(lines.find(l => l.startsWith('data: '))?.slice(6) ?? 'null');
      return { event, data };
    });
}

// 1. Live text streaming for stateless chat
{
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 'draft', providerMetadata: { openai: { phase: 'commentary' } } },
        { type: 'text-delta', id: 'draft', delta: '{"guests":4}' },
        { type: 'text-end', id: 'draft' },
        { type: 'text-delta', id: '1', delta: 'Tables open at ' },
        { type: 'text-delta', id: '1', delta: '19:00 and 20:00.' },
        {
          type: 'finish',
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 4 }, outputTokens: { total: 6 } },
        },
      ],
    },
  ]);
  const agent = createAgent({ model });
  const reply = agent.stream('Any tables tonight?');
  const events = [];
  const iterator = reply.stream[Symbol.asyncIterator]();
  while (true) {
    const event = await iterator.next();
    if (event.done) break;
    events.push(event.value);
  }
  // Read the final usage only after the consumer has exhausted the stream.
  const result = await reply.result;
  assert.equal(result.status, 'completed');
  assert.equal(result.output, 'Tables open at 19:00 and 20:00.');
  assert.deepEqual(result.usage, { requests: 1, inputTokens: 4, outputTokens: 6, totalTokens: 10 });
  assert.deepEqual(events, [
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: 'Tables open at ' },
    { type: 'text', text: '19:00 and 20:00.' },
  ]);
}

// Saving can still fail after the provider has finished the draft.
{
  const model = scriptedStream([
    {
      parts: [
        { type: 'text-delta', id: '1', delta: 'Draft' },
        { type: 'finish', finishReason: { unified: 'stop' } },
      ],
    },
  ]);
  const storage = { ...memoryStorage(), save: async () => false };
  const reply = createAgent({ model }).stream('Hello', { storage });
  const events = [];
  for await (const event of reply.stream) events.push(event.type);
  await assert.rejects(reply.result, { reason: 'thread_conflict' });
  assert.deepEqual(events, ['progress', 'text', 'reset']);
}

// Invalid final usage must retract a draft in a budgeted turn.
{
  const model = scriptedStream([
    {
      parts: [
        { type: 'text-delta', id: '1', delta: 'Draft' },
        { type: 'finish', finishReason: { unified: 'stop' }, usage: { raw: { total_tokens: -1 } } },
      ],
    },
  ]);
  const reply = createAgent({ model }).stream('Hello', { tokenBudget: 10 });
  const events = [];
  for await (const event of reply.stream) events.push(event.type);
  await assert.rejects(reply.result, { reason: 'limit', limitReason: 'token_budget' });
  assert.deepEqual(events, ['progress', 'text', 'reset']);
}

// 2. Tool selection progress + preamble reset -> read -> final live text
{
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: 'Let me check...' },
        { type: 'tool-input-start', id: 'tc1', toolName: 'tables' },
        { type: 'tool-call', toolCallId: 'tc1', toolName: 'tables', input: '{"guests":4}' },
        {
          type: 'finish',
          finishReason: { unified: 'tool-calls' },
          usage: { inputTokens: { total: 5 }, outputTokens: { total: 5 } },
        },
      ],
    },
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '2', delta: '19:00 ' },
        { type: 'text-delta', id: '2', delta: 'is open.' },
        {
          type: 'finish',
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 5 }, outputTokens: { total: 5 } },
        },
      ],
    },
  ]);
  const agent = createAgent({ model, tools: { tables: readTables() }, limits: { maxSteps: 1 } });
  const reply = agent.stream('Any table for 4?', { context: { guest: 'Ada' } });
  const events = [];
  for await (const event of reply.stream) events.push(event);
  const res = await reply.result;
  assert.equal(res.status, 'completed');
  assert.equal(res.output, '19:00 is open.');
  assert.equal(res.usage.requests, 2);
  assert.deepEqual(events, [
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: 'Let me check...' },
    { type: 'reset' },
    { type: 'progress', stage: 'tool', description: 'List open tables for the party size' },
    { type: 'progress', stage: 'read', description: 'List open tables for the party size' },
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: '19:00 ' },
    { type: 'text', text: 'is open.' },
  ]);
}

// Only the model sees the projection. Even a transient rejected delta would reach the user.
{
  const sent = [];
  const reviewed = [];
  const storage = memoryStorage();
  const model = scriptedStream(
    [
      {
        parts: [
          { type: 'tool-call', toolCallId: 'tc1', toolName: 'tables', input: '{"guests":4}' },
          { type: 'finish', finishReason: { unified: 'tool-calls' } },
        ],
      },
      ...[review.draft, review.answer].map(delta => ({
        parts: [
          { type: 'text-delta', id: '1', delta },
          { type: 'finish', finishReason: { unified: 'stop' } },
        ],
      })),
    ],
    { onCall: (_, { prompt }) => sent.push(prompt) },
  );
  const agent = createAgent({
    model,
    tools: { tables: readTables() },
    plugins: [
      {
        id: 'earliest',
        hooks: {
          beforeGenerate({ getReads }) {
            if (getReads().length)
              return { answer: review.direct, replacements: [{ readIndex: 0, result: review.projection }] };
          },
        },
      },
      {
        id: 'review',
        hooks: {
          afterGenerate({ text, getReads, step }) {
            if (!text) return;
            reviewed.push([step, text, getReads()[0].result]);
            if (text !== review.answer) return { retry: { feedback: review.feedback } };
          },
        },
      },
    ],
  });
  const reply = agent.stream(review.question, { storage });
  let visible = '';
  for await (const event of reply.stream) if (event.type === 'text') visible += event.text;
  const result = await reply.result;
  assert.equal(visible, review.answer);
  assert.equal(result.output, review.answer);
  assert.deepEqual(reviewed, [
    [1, review.direct, review.original],
    [1, review.draft, review.original],
    [2, review.answer, review.original],
  ]);
  assert.ok(!JSON.stringify(sent).includes(review.direct));
  const projected = sent.slice(1).map(prompt => prompt.find(m => m.role === 'tool').content[0].output.value);
  assert.deepEqual(projected, [review.projection, review.projection]);
  const { messages } = await storage.load(result.threadId);
  assert.deepEqual(
    messages.map(m => m.content),
    [review.question, review.answer],
  );
  assert.deepEqual(messages[1].tools[0].output, review.original);
}

// 3. Buffer text on turns with authorized actions.
{
  const book = tool({
    id: 'booking.create',
    description: 'Create a booking',
    inputSchema: z.object({ guests: z.number().int().positive() }),
    outputSchema: z.object({
      ledgerId: z.string().meta({ description: 'Internal billing key', examples: ['bill-42'] }),
    }),
    preview: ({ guests }) => ({
      summary: `Book for ${guests}`,
      changes: { guests },
      revision: 'r1',
    }),
    execute: () => ({ ledgerId: 'bill-42' }),
  });

  // 3a. Return the completed answer without streaming draft text.
  const storage = memoryStorage();
  const modelA = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: 'We are open ' },
        { type: 'text-delta', id: '1', delta: 'until 22:00.' },
        {
          type: 'finish',
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 4 }, outputTokens: { total: 6 } },
        },
      ],
    },
  ]);
  const agentA = createAgent({ model: modelA, tools: { book }, version: '1' });
  const replyA = agentA.stream('When do you close?', { context: {}, storage });
  const eventsA = [];
  for await (const event of replyA.stream) eventsA.push(event);
  const resA = await replyA.result;
  assert.equal(resA.status, 'completed');
  assert.equal(resA.output, 'We are open until 22:00.');
  assert.deepEqual(eventsA, [{ type: 'progress', stage: 'generate' }]);

  const padded = scriptedStream([
    {
      parts: [
        { type: 'text-delta', id: '1', delta: ' '.repeat(17000) },
        { type: 'text-delta', id: '1', delta: 'Later' },
        { type: 'finish', finishReason: { unified: 'stop' } },
      ],
    },
  ]);
  const oversized = createAgent({ model: padded, tools: { book }, version: '1' }).stream('Hours?', { storage });
  await assert.rejects(oversized.result, { reason: 'limit' });

  // 3b. Send progress for selection and preview without draft text.
  const requests = [];
  const modelB = scriptedStream(
    [
      {
        parts: [
          { type: 'stream-start', warnings: [] },
          { type: 'text-delta', id: '1', delta: 'Checking...'.repeat(2000) },
          { type: 'tool-input-start', id: 'tc1', toolName: 'book' },
          { type: 'tool-call', toolCallId: 'tc1', toolName: 'book', input: '{"guests":4}' },
          {
            type: 'finish',
            finishReason: { unified: 'tool-calls' },
            usage: { inputTokens: { total: 4 }, outputTokens: { total: 6 } },
          },
        ],
      },
    ],
    { onCall: (_, options) => requests.push(options) },
  );
  const agentB = createAgent({ model: modelB, tools: { book }, version: '1' });
  const replyB = agentB.stream('Book a table for 4', { context: {}, storage });
  const eventsB = [];
  for await (const event of replyB.stream) eventsB.push(event);
  const resB = await replyB.result;
  assert.equal(resB.status, 'pending');
  const [spec] = requests[0].tools;
  assert.match(spec.description, /Create a booking/);
  assert.ok(spec.inputSchema.properties.guests);
  assert.doesNotMatch(JSON.stringify(requests), /ledgerId|Internal billing key|bill-42/);
  assert.deepEqual(eventsB, [
    { type: 'progress', stage: 'generate' },
    { type: 'progress', stage: 'tool', description: 'Create a booking' },
    { type: 'progress', stage: 'preview', description: 'Create a booking' },
  ]);
}

// 4. Structured output and tiered classification never stream internal/JSON text
{
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: ' '.repeat(17000) + '{"count":2}' },
        {
          type: 'finish',
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 3 }, outputTokens: { total: 3 } },
        },
      ],
    },
  ]);
  const agent = createAgent({ model });
  const reply = agent.stream('Count', { output: z.object({ count: z.number() }) });
  const events = [];
  for await (const event of reply.stream) events.push(event);
  const res = await reply.result;
  assert.equal(res.status, 'completed');
  assert.deepEqual(res.output, { count: 2 });
  assert.deepEqual(events, [{ type: 'progress', stage: 'generate' }]);
}

{
  const calls = [];
  const routine = scriptedStream(
    [
      { text: '{"tier":"routine","confidence":0.9}' }, // classify -> doGenerate
      {
        parts: [
          { type: 'stream-start', warnings: [] },
          { type: 'text-delta', id: '1', delta: 'Routed ' },
          { type: 'text-delta', id: '1', delta: 'answer.' },
          {
            type: 'finish',
            finishReason: { unified: 'stop' },
            usage: { inputTokens: { total: 3 }, outputTokens: { total: 3 } },
          },
        ],
      },
    ],
    { onCall: method => calls.push(method) },
  );
  const agent = createAgent({ model: { routine, reasoning: routine, advanced: routine } });
  const reply = agent.stream('Hi');
  const events = [];
  for await (const event of reply.stream) events.push(event);
  const res = await reply.result;
  assert.equal(res.status, 'completed');
  assert.equal(res.output, 'Routed answer.');
  assert.deepEqual(calls, ['doGenerate', 'doStream']);
  assert.deepEqual(events, [
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: 'Routed ' },
    { type: 'text', text: 'answer.' },
  ]);
}

// 4b. Attachment answers buffer until the provider finish is authoritative
{
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: 'A menu match.' },
        { type: 'finish', finishReason: { unified: 'stop' }, usage: undefined },
      ],
    },
  ]);
  const reply = createAgent({ model }).stream('Which dish matches?', {
    files: [{ mediaType: 'image/jpeg', data: new Uint8Array([1]) }],
  });
  const events = [];
  for await (const event of reply.stream) events.push(event);
  const res = await reply.result;
  assert.equal(res.output, 'A menu match.');
  assert.deepEqual(events, [{ type: 'progress', stage: 'generate' }]);
}

// 5. Fallback when model only implements doGenerate
{
  const fallback = {
    async doGenerate() {
      return {
        content: [{ type: 'text', text: 'Buffered reply' }],
        finishReason: { unified: 'stop' },
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 3 } },
      };
    },
  };
  const agent = createAgent({ model: fallback });
  const reply = agent.stream('Hello');
  const events = [];
  for await (const event of reply.stream) events.push(event);
  const res = await reply.result;
  assert.equal(res.status, 'completed');
  assert.equal(res.output, 'Buffered reply');
  assert.deepEqual(res.usage, { requests: 1, inputTokens: 2, outputTokens: 3, totalTokens: 5 });
  // A failed stream request must never dispatch a second request.
  for (const cancel of [false, true]) {
    const controller = new AbortController();
    const failure = new Error('Not implemented');
    let retries = 0;
    const model = {
      async doStream() {
        if (cancel) controller.abort();
        throw failure;
      },
      async doGenerate() {
        retries++;
        return fallback.doGenerate();
      },
    };
    const reply = createAgent({ model }).stream('Again', { signal: controller.signal });
    await assert.rejects(reply.result, error => error === (cancel ? controller.signal.reason : failure));
    assert.equal(retries, 0);
  }
  assert.deepEqual(events, [{ type: 'progress', stage: 'generate' }]);
}

// A provider failure can arrive in a finish part even without an error event.
for (const [streaming, unified, cancel] of [
  [true, 'error'],
  [false, 'error'],
  [false, 'interrupted'],
  [false, 'error', true],
  [false, 'interrupted', true],
]) {
  const controller = new AbortController();
  const finishReason = { unified };
  const usage = { inputTokens: { total: 2 }, outputTokens: { total: 1 } };
  const calls = [];
  const model = {
    async doGenerate() {
      calls.push('generate');
      if (cancel) controller.abort();
      return { content: [{ type: 'text', text: 'Partial' }], finishReason, usage };
    },
  };
  if (streaming) {
    model.doStream = async () => {
      calls.push('stream');
      return {
        stream: streamFrom([
          { type: 'text-delta', id: '1', delta: 'Partial' },
          { type: 'finish', finishReason, usage },
        ]),
      };
    };
  }
  const { turn, logger } = capture();
  const storage = memoryStorage();
  const newThreadId = crypto.randomUUID();
  const reply = createAgent({ model, logger }).stream('Check availability', {
    storage,
    newThreadId,
    signal: controller.signal,
  });
  const events = await Array.fromAsync(reply.stream);
  assert.deepEqual(calls, [streaming ? 'stream' : 'generate']);
  await assert.rejects(reply.result, err =>
    cancel ? err === controller.signal.reason : err instanceof AgentError && err.reason === 'error',
  );
  assert.equal(events.filter(e => e.type === 'reset').length, streaming ? 1 : 0);
  assert.equal(turn.totalTokens, 3);
  assert.equal(await storage.load(newThreadId), undefined);
}

// 6. 16 KiB limit stop emits reset and rejects reply.result with AgentError('limit')
{
  const chunk = 'a'.repeat(9 * 1024);
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: chunk },
        { type: 'text-delta', id: '1', delta: chunk },
        {
          type: 'finish',
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 4 }, outputTokens: { total: 4 } },
        },
      ],
    },
  ]);
  const agent = createAgent({ model });
  const reply = agent.stream('Write a lot');
  const events = [];
  for await (const event of reply.stream) events.push(event);
  await assert.rejects(reply.result, err => err instanceof AgentError && err.reason === 'limit');
  assert.deepEqual(events, [{ type: 'progress', stage: 'generate' }, { type: 'text', text: chunk }, { type: 'reset' }]);
}

// A provider may split a UTF-16 surrogate pair between deltas.
for (const extra of ['', '!']) {
  const deltas = ['a'.repeat(16378), ...'🌍'.split(''), 'b', 'c', extra];
  const parts = deltas.map(delta => ({ type: 'text-delta', id: '1', delta }));
  const model = scriptedStream([{ parts: [...parts, { type: 'finish', finishReason: { unified: 'stop' } }] }]);
  const storage = memoryStorage();
  if (extra) storage.save = assert.fail;
  const reply = createAgent({ model }).stream('Describe', { storage });
  if (extra) await assert.rejects(reply.result, { reason: 'limit' });
  else assert.equal((await reply.result).output, deltas.join(''));
}

// 7. HTTP SSE streaming emits progress, text, reset, result
{
  const sent = [],
    hooks = [];
  function beforeGenerate({ step, getReads }) {
    const reads = getReads();
    hooks.push(step);
    if (reads.length)
      return { activeTools: [], notes: [{ readIndex: 0, text: 'Last slot: ' + reads[0].result.at(-1) }] };
  }
  const steps = [
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: 'Checking...' },
        { type: 'tool-input-start', id: 'tc1', toolName: 'tables' },
        { type: 'tool-call', toolCallId: 'tc1', toolName: 'tables', input: '{"guests":2}' },
        {
          type: 'finish',
          finishReason: { unified: 'tool-calls' },
          usage: { inputTokens: { total: 3 }, outputTokens: { total: 3 } },
        },
      ],
    },
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '2', delta: '20:00 open.' },
        {
          type: 'finish',
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 3 }, outputTokens: { total: 3 } },
        },
      ],
    },
  ];
  const model = scriptedStream(steps, { onCall: (_, options) => sent.push(options) });
  const plugins = [{ id: 'last-slot', hooks: { beforeGenerate } }];
  const agent = createAgent({ model, tools: { tables: readTables() }, plugins });
  const req = new Request('https://app.test/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ question: 'Table for 2?' }),
  });
  const res = await agent.handle(req, { context: { guest: 'Ada' } });
  assert.equal(res.status, 200);
  const frames = parseSse(await res.text());
  assert.deepEqual(hooks, [0, 1]);
  assert.deepEqual(sent[1].tools, []);
  assert.equal(sent[1].prompt.at(-1).content[0].output.value, '["19:00","20:00"]\nLast slot: 20:00');
  assert.deepEqual(frames, [
    { event: 'progress', data: { stage: 'generate' } },
    { event: 'text', data: 'Checking...' },
    { event: 'reset', data: null },
    { event: 'progress', data: { stage: 'tool', description: 'List open tables for the party size' } },
    { event: 'progress', data: { stage: 'read', description: 'List open tables for the party size' } },
    { event: 'progress', data: { stage: 'generate' } },
    { event: 'text', data: '20:00 open.' },
    { event: 'result', data: { status: 'completed', output: '20:00 open.' } },
  ]);
}

// A truncated response clears the draft before the HTTP stream reports failure.
{
  const model = scriptedStream([{ parts: [{ type: 'text-delta', id: '1', delta: 'Partial' }] }]);
  const response = await createAgent({ model }).handle(
    new Request('https://app.test/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ question: 'Hello' }),
    }),
  );
  assert.deepEqual(
    parseSse(await response.text()).map(frame => frame.event),
    ['progress', 'text', 'reset', 'error'],
  );
}

// 8. Early break cancels in-flight stream and does not persist unconfirmed text
{
  let aborted = false;
  let saved = 0;
  const baseStorage = memoryStorage();
  const storage = {
    load: key => baseStorage.load(key),
    save(...args) {
      saved++;
      return baseStorage.save(...args);
    },
  };
  const model = scriptedStream([
    options => {
      options.abortSignal?.addEventListener('abort', () => {
        aborted = true;
      });
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-delta', id: '1', delta: 'Partial' });
          },
        }),
      };
    },
  ]);
  const agent = createAgent({ model });
  const reply = agent.stream('Hello', { storage });
  const received = [];
  for await (const event of reply.stream) {
    received.push(event);
    if (event.type === 'text') break;
  }
  await assert.rejects(reply.result);
  assert.equal(aborted, true);
  assert.equal(saved, 0);
  assert.deepEqual(received, [
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: 'Partial' },
  ]);
}

// 8b. Early break waits for provider cancellation cleanup before iteration finishes
{
  let cancelStarted = false;
  let cancelFinished = false;
  let finishCancel;
  const cancelGate = new Promise(resolve => {
    finishCancel = resolve;
  });
  const model = scriptedStream([
    () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
          controller.enqueue({ type: 'text-delta', id: '1', delta: 'Partial' });
        },
        async cancel() {
          cancelStarted = true;
          await cancelGate;
          cancelFinished = true;
        },
      }),
    }),
  ]);
  const reply = createAgent({ model }).stream('Hello');
  const consume = (async () => {
    for await (const event of reply.stream) {
      if (event.type === 'text') break;
    }
  })();
  for (let i = 0; !cancelStarted && i < 100; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelStarted, true);
  finishCancel();
  await consume;
  assert.equal(cancelFinished, true);
  await assert.rejects(reply.result);
}

// 8c. close() before the first iteration cancels the turn deterministically
{
  let saved = 0;
  const baseStorage = memoryStorage();
  const storage = {
    load: key => baseStorage.load(key),
    save(...args) {
      saved++;
      return baseStorage.save(...args);
    },
  };
  const model = scriptedStream([
    () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
        },
      }),
    }),
  ]);
  const reply = createAgent({ model }).stream('Hello', { storage });
  await reply.close();
  await assert.rejects(reply.result);
  assert.equal(saved, 0);
}

// 8d. A closed stream iterator must not yield buffered events after return().
{
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: 'First' },
        { type: 'text-delta', id: '1', delta: 'Second' },
        { type: 'finish', finishReason: { unified: 'stop' } },
      ],
    },
  ]);
  const reply = createAgent({ model }).stream('Hello');
  await reply.result;
  const iterator = reply.stream[Symbol.asyncIterator]();
  assert.deepEqual(await iterator.next(), { value: { type: 'progress', stage: 'generate' }, done: false });
  assert.deepEqual(await iterator.return(), { value: undefined, done: true });
  assert.deepEqual(await iterator.next(), { value: undefined, done: true });
}

for (const { text, finish, tokens, logged } of failures.invalidReplies) {
  const { turn, logger } = capture();
  const parts = [{ type: 'text-delta', id: '1', delta: text }];
  if (finish)
    parts.push({
      type: 'finish',
      finishReason: { unified: finish.replace('_', '-') },
      usage: tokens === null ? undefined : { raw: { total_tokens: tokens } },
    });
  const agent = createAgent({ model: scriptedStream([{ parts }]), logger });
  const storage = { ...memoryStorage(), save: () => assert.fail('Saved an invalid reply') };
  const reply = agent.stream('Hello', { storage });
  await assert.rejects(reply.result, /Incomplete model stream/);
  assert.equal(turn.failed, true);
  assert.equal(turn.totalTokens ?? null, logged);
  assert.equal((await Array.fromAsync(reply.stream)).filter(e => e.type === 'reset').length, 1);
}

// An interrupted generation must never save a partial answer or dispatch a write.
{
  const partial = { type: 'text-delta', id: '1', delta: 'Partial' };
  for (const parts of [
    [partial, { type: 'finish', finishReason: { unified: 'interrupted' } }],
    [
      partial,
      { type: 'tool-input-start', id: 'c', toolName: 'tables' },
      { type: 'finish', finishReason: { unified: 'tool-calls' } },
    ],
  ]) {
    const model = scriptedStream([{ parts }]);
    const agent = createAgent({ model, tools: { tables: readTables() } });
    const storage = { ...memoryStorage(), save: () => assert.fail('Saved an unfinished answer') };
    const reply = agent.stream('Table for 4?', { storage });
    const events = await Array.fromAsync(reply.stream);
    await assert.rejects(reply.result, /Incomplete model stream/);
    assert.equal(events.filter(e => e.type === 'reset').length, 1);
  }

  let writes = 0;
  const book = tool({
    id: 'booking.create',
    description: 'Book a table',
    inputSchema: z.object({ guests: z.int() }),
    outputSchema: z.number(),
    preview: () => assert.fail('Unexpected preview'),
    execute: () => ++writes,
  });
  const call = { type: 'tool-call', toolCallId: 'c', toolName: 'book', input: '{"guests":4}' };
  for (const [unified, content] of [
    ['stop', [call]],
    ['tool-calls', [{ type: 'text', text: 'Partial' }]],
  ]) {
    const model = { doGenerate: async () => ({ content, finishReason: { unified } }) };
    const agent = createAgent({ model, tools: { book }, version: '1' });
    const storage = memoryStorage();
    const newThreadId = crypto.randomUUID();
    await assert.rejects(
      agent.run('Book a table for 4', { storage, newThreadId, preview: false }),
      /Incomplete model response/,
    );
    assert.equal(writes, 0);
    assert.equal(await storage.load(newThreadId), undefined);
  }
  const stop = { type: 'finish', finishReason: { unified: 'stop' } };
  const finish = { type: 'finish', finishReason: { unified: 'tool-calls' } };
  function streamBooking(parts, options) {
    const model = scriptedStream([{ parts }]);
    const agent = createAgent({ model, tools: { book }, version: '1' });
    return agent.stream('Book a table for 4', { ...options, preview: false }).result;
  }

  // A second stream-start cannot retract an earlier unsupported attachment warning.
  const unsupported = [
    { type: 'stream-start', warnings: [{ type: 'unsupported', feature: 'image/png' }] },
    { type: 'stream-start', warnings: [] },
    call,
    finish,
  ];
  const files = [{ mediaType: 'image/png', data: Uint8Array.of(1) }];
  await assert.rejects(streamBooking(unsupported, { files, storage: memoryStorage() }), { reason: 'error' });
  assert.equal(writes, 0);
  const start = { type: 'tool-input-start', id: 'c', toolName: 'book' };
  // Never wait for a final call before bounding an unfinished input.
  const { character, repeat, calls: count } = failures.oversizedInput;
  const large = character.repeat(repeat);
  const complete = { ...call, input: JSON.stringify({ note: large }) };
  for (const parts of [
    [start, ...Array(count).fill({ type: 'tool-input-delta', id: 'c', delta: large })],
    [start, { ...start, id: large }, { ...start, id: large + '2' }],
    [complete, { ...complete, toolCallId: 'd' }],
    [start, complete, { ...start, id: 'd' }, { ...complete, toolCallId: 'd' }],
  ]) {
    let cancelled = false;
    const model = scriptedStream([
      () => ({
        stream: new ReadableStream(
          {
            pull(controller) {
              if (!parts.length) throw new Error('Kept buffering tool input');
              controller.enqueue(parts.shift());
            },
            cancel() {
              cancelled = true;
            },
          },
          { highWaterMark: 0 },
        ),
      }),
    ]);
    const agent = createAgent({ model, tools: { book }, version: '1' });
    const reply = agent.stream('Book', { storage: memoryStorage(), preview: false });
    await assert.rejects(reply.result, { reason: 'limit' });
    assert.equal(cancelled, true);
    assert.equal(writes, 0);
  }
  function raw(rawValue) {
    return { type: 'raw', rawValue };
  }
  const orphan = { type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', id: 'other' } };
  for (const parts of [
    [call],
    [call, stop, finish],
    [finish, call],
    [call, finish, call],
    [call, finish, raw({ choices: [{ index: 0, delta: { refusal: 'Cannot book' } }] })],
    [call, finish, raw(orphan)],
    [start, { ...call, toolCallId: 'other' }, finish],
    [{ ...start, toolName: 'lookup' }, call, finish],
    [start, call, { ...start, id: 'other' }, finish],
    [start, { type: 'tool-input-delta', id: 'c', delta: '{"guests":' }, call, finish],
    ...['{"guests":', '{"guests":2}', '{"guests":2,"guests":4}'].map(delta => [
      start,
      { type: 'tool-input-delta', id: 'c', delta },
      { type: 'tool-input-end', id: 'c' },
      call,
      finish,
    ]),
  ]) {
    const storage = memoryStorage();
    const newThreadId = crypto.randomUUID();
    await assert.rejects(streamBooking(parts, { storage, newThreadId }), /Incomplete model stream/);
    assert.equal(writes, 0);
    assert.equal(await storage.load(newThreadId), undefined);
  }

  // Usage alone can still follow a completed call.
  const usage = raw({ choices: [], usage: { total_tokens: 3 } });
  const result = await streamBooking([call, finish, usage], { storage: memoryStorage() });
  assert.equal(result.status, 'executed');
  assert.equal(writes, 1);

  // The final call repeats the streamed arguments and must not spend the budget twice.
  const padded = { ...call, input: call.input + ' '.repeat(9000) };
  const accepted = await streamBooking(
    [
      start,
      { type: 'tool-input-delta', id: 'c', delta: padded.input },
      { type: 'tool-input-end', id: 'c' },
      padded,
      finish,
    ],
    { storage: memoryStorage() },
  );
  assert.equal(accepted.status, 'executed');
  assert.equal(writes, 2);
}

// Cancellation can arrive before the provider returns the stream.
{
  let cancelled = false;
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const model = scriptedStream([
    async () => {
      entered.resolve();
      await gate.promise;
      return {
        stream: new ReadableStream({
          cancel() {
            cancelled = true;
          },
        }),
      };
    },
  ]);
  const reply = createAgent({ model }).stream('Hello');
  await entered.promise;
  const closing = reply.close();
  gate.resolve();
  await closing;
  await assert.rejects(reply.result, { name: 'AbortError' });
  assert.equal(cancelled, true);
}

// Deliver each event once and finish every outstanding read in order.
{
  const gate = Promise.withResolvers();
  const model = scriptedStream([
    async () => {
      await gate.promise;
      return {
        stream: streamFrom([
          { type: 'text-delta', id: '1', delta: 'Hi' },
          { type: 'finish', finishReason: { unified: 'stop' } },
        ]),
      };
    },
  ]);
  const reply = createAgent({ model }).stream('Hello');
  const iterator = reply.stream[Symbol.asyncIterator]();
  await iterator.next();
  const first = iterator.next();
  const last = iterator.next();
  const extra = iterator.next();
  gate.resolve();
  await reply.result;
  assert.deepEqual(await first, { value: { type: 'text', text: 'Hi' }, done: false });
  assert.equal((await last).done, true);
  assert.equal((await extra).done, true);
}

// 9. Mid-stream error resets streamed text, rejects result, and does not persist
{
  let saved = 0;
  const baseStorage = memoryStorage();
  const storage = {
    load: key => baseStorage.load(key),
    save(...args) {
      saved++;
      return baseStorage.save(...args);
    },
  };
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '1', delta: 'Partial' },
        { type: 'error', error: new Error('stream boom') },
      ],
    },
  ]);
  const agent = createAgent({ model });
  const reply = agent.stream('Hello', { storage });
  const events = [];
  for await (const event of reply.stream) events.push(event);
  await assert.rejects(reply.result, /stream boom/);
  assert.equal(saved, 0);
  assert.deepEqual(events, [
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: 'Partial' },
    { type: 'reset' },
  ]);
}

// 10. Unauthorized or unknown tool names do not leak descriptions; whitespace-only text resets
{
  const secretTool = tool({
    description: 'Secret admin tool',
    enabled: () => false,
    inputSchema: z.object({}),
    outputSchema: z.object({ ok: z.boolean() }),
    execute: () => ({ ok: true }),
  });
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'tool-input-start', id: 'tc1', toolName: 'secretTool' },
        { type: 'tool-call', toolCallId: 'tc1', toolName: 'secretTool', input: '{}' },
        {
          type: 'finish',
          finishReason: { unified: 'tool-calls' },
          usage: { inputTokens: { total: 2 }, outputTokens: { total: 2 } },
        },
      ],
    },
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-delta', id: '2', delta: 'Not allowed.' },
        {
          type: 'finish',
          finishReason: { unified: 'stop' },
          usage: { inputTokens: { total: 2 }, outputTokens: { total: 2 } },
        },
      ],
    },
  ]);
  const agent = createAgent({ model, tools: { secretTool } });
  const reply = agent.stream('Run secret');
  const events = [];
  for await (const event of reply.stream) events.push(event);
  const res = await reply.result;
  assert.equal(res.status, 'completed');
  assert.equal(res.output, 'Not allowed.');
  assert.deepEqual(events, [
    { type: 'progress', stage: 'generate' },
    { type: 'progress', stage: 'tool' },
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: 'Not allowed.' },
  ]);
}

// A late consumer must see only discarded drafts reset, before the next generation.
for (const { text, retry } of failures.drafts) {
  const model = scriptedStream(
    [text, 'Recovered.'].map(delta => ({
      parts: [
        { type: 'text-delta', id: '1', delta },
        { type: 'finish', finishReason: { unified: 'stop' } },
      ],
    })),
  );
  const reply = createAgent({ model }).stream('Hello');
  const result = await reply.result;
  const progress = { type: 'progress', stage: 'generate' };
  const expected = [progress, { type: 'text', text }];
  if (retry) expected.push({ type: 'reset' }, progress, { type: 'text', text: 'Recovered.' });
  assert.equal(result.output, retry ? 'Recovered.' : text);
  assert.deepEqual(await Array.fromAsync(reply.stream), expected);
}

// 10b. Access revocation during provider streaming gates descriptions and text disclosure
{
  const access = { allowed: true };
  const gatedTables = tool({
    description: 'List open tables for the party size',
    enabled: context => context.allowed,
    inputSchema: z.object({ guests: z.number().int().positive() }),
    outputSchema: z.array(z.string()),
    execute: () => ['19:00'],
  });
  // A saved turn is bound to the exact tool set, even when access expands.
  const expanded = { allowed: false };
  const model = scriptedStream([
    () => ({
      stream: streamFrom(
        [
          { type: 'text-delta', id: '1', delta: 'Unconfirmed' },
          { type: 'finish', finishReason: { unified: 'stop' } },
        ],
        () => {
          expanded.allowed = true;
        },
      ),
    }),
  ]);
  const changed = createAgent({ model, tools: { tables: gatedTables } }).stream('Any tables?', {
    context: expanded,
    storage: memoryStorage(),
  });
  await assert.rejects(changed.result, /Access denied/);
  assert.deepEqual(await Array.fromAsync(changed.stream), [{ type: 'progress', stage: 'generate' }]);

  const revokeBeforeTool = scriptedStream([
    () => ({
      stream: streamFrom(
        [
          { type: 'stream-start', warnings: [] },
          { type: 'tool-input-start', id: 'tc1', toolName: 'tables' },
          { type: 'tool-call', toolCallId: 'tc1', toolName: 'tables', input: '{"guests":2}' },
          { type: 'finish', finishReason: { unified: 'tool-calls' }, usage: undefined },
        ],
        part => {
          if (part.type === 'tool-input-start') access.allowed = false;
        },
      ),
    }),
  ]);
  const revoked = createAgent({ model: revokeBeforeTool, tools: { tables: gatedTables } }).stream('Table for 2?', {
    context: access,
  });
  const revokedEvents = [];
  for await (const event of revoked.stream) revokedEvents.push(event);
  await assert.rejects(revoked.result, /Access denied/);
  assert.deepEqual(revokedEvents, [
    { type: 'progress', stage: 'generate' },
    { type: 'progress', stage: 'tool' },
  ]);

  const textAccess = { allowed: true };
  const revokeBeforeText = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'tool-input-start', id: 'tc1', toolName: 'tables' },
        { type: 'tool-call', toolCallId: 'tc1', toolName: 'tables', input: '{"guests":2}' },
        { type: 'finish', finishReason: { unified: 'tool-calls' }, usage: undefined },
      ],
    },
    () => ({
      stream: streamFrom(
        [
          { type: 'stream-start', warnings: [] },
          { type: 'text-delta', id: '1', delta: '19:00 open.' },
          { type: 'finish', finishReason: { unified: 'stop' }, usage: undefined },
        ],
        part => {
          if (part.type === 'text-delta') textAccess.allowed = false;
        },
      ),
    }),
  ]);
  const textReply = createAgent({ model: revokeBeforeText, tools: { tables: gatedTables } }).stream('Table for 2?', {
    context: textAccess,
  });
  const textEvents = [];
  for await (const event of textReply.stream) textEvents.push(event);
  await assert.rejects(textReply.result, /Access denied/);
  assert.deepEqual(textEvents, [
    { type: 'progress', stage: 'generate' },
    { type: 'progress', stage: 'tool', description: 'List open tables for the party size' },
    { type: 'progress', stage: 'read', description: 'List open tables for the party size' },
    { type: 'progress', stage: 'generate' },
  ]);
}

// Missing or partial usage permits the lookup but not a second model call.
for (const usage of [undefined, { inputTokens: { total: 2 } }]) {
  calls.length = 0;
  const model = scriptedStream([
    {
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'tool-input-start', id: 'tc1', toolName: 'tables' },
        { type: 'tool-call', toolCallId: 'tc1', toolName: 'tables', input: '{"guests":2}' },
        { type: 'finish', finishReason: { unified: 'tool-calls' }, usage },
      ],
    },
  ]);
  const agent = createAgent({ model, tools: { tables } });
  const reply = agent.stream('Table for 2?', { context: { guest: 'Ada' }, tokenBudget: 1000 });
  for await (const _ of reply.stream) {
    // drain
  }
  await assert.rejects(
    reply.result,
    err => err instanceof AgentError && err.reason === 'limit' && err.limitReason === 'token_budget',
  );
  assert.deepEqual(calls, [2]);
}

// An attachment hides draft text, but does not increase the answer limit.
{
  let pulls = 0;
  const model = scriptedStream([
    () => ({
      stream: new ReadableStream({
        pull(controller) {
          if (++pulls > 3) throw new Error('Kept reading an oversized answer');
          controller.enqueue({ type: 'text-delta', id: '1', delta: 'a'.repeat(9000) });
        },
      }),
    }),
  ]);
  const reply = createAgent({ model }).stream('Describe', {
    files: [{ mediaType: 'image/jpeg', data: new Uint8Array([1]) }],
  });
  await assert.rejects(reply.result, { reason: 'limit' });
  assert.deepEqual(await Array.fromAsync(reply.stream), [{ type: 'progress', stage: 'generate' }]);
}

console.log('TypeScript streaming tests passed');
