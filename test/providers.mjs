import { capture } from './turn.mjs';
// Check real provider serialization with a local HTTP substitute, never credentials.
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { workersProvider } from '@agent-inside/core/cloudflare';
import { z } from 'zod';
import { tables, calls } from './tools.ts';

const text = '{"count":4}';
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const files = [{ data: Buffer.from(image, 'base64'), mediaType: 'image/png' }];
const output = z.strictObject({ count: z.int() });
const responses = [
  [
    opts => createOpenAI(opts)('gpt-4.1'),
    {
      output: [
        { type: 'message', id: 'm', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] },
      ],
      usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 },
    },
  ],
  [
    opts => createOpenAI(opts).chat('gpt-4.1'),
    {
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 2 },
    },
  ],
  [
    opts => createAnthropic(opts)('claude-sonnet-4-6'),
    {
      type: 'message',
      id: 'test',
      role: 'assistant',
      model: 'claude-sonnet-4-6',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 5, output_tokens: 2 },
    },
  ],
  [
    opts => createGoogleGenerativeAI(opts)('gemini-2.5-flash'),
    {
      candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: null },
    },
  ],
];
for (const [connect, response] of responses) {
  let calls = 0;
  const model = connect({
    apiKey: 'local',
    async fetch(url, init) {
      calls++;
      const body = JSON.parse(String(init.body));
      const path = new URL(url).pathname;
      let schema;
      if (path.endsWith('/responses')) {
        assert.equal(body.input.at(-1).content.at(-1).type, 'input_image');
        assert.equal(body.text.format.type, 'json_schema');
        schema = body.text.format.schema;
      } else if (path.endsWith('/chat/completions')) {
        assert.equal(body.messages.at(-1).content.at(-1).type, 'image_url');
        assert.equal(body.response_format.type, 'json_schema');
        schema = body.response_format.json_schema.schema;
      } else if (path.endsWith('/messages')) {
        assert.equal(body.messages.at(-1).content.at(-1).type, 'image');
        assert.equal(body.output_config.format.type, 'json_schema');
        schema = body.output_config.format.schema;
      } else {
        assert.match(path, /:generateContent$/);
        assert.equal(body.contents.at(-1).parts.at(-1).inlineData.mimeType, 'image/png');
        assert.equal(body.generationConfig.responseMimeType, 'application/json');
        schema = body.generationConfig.responseJsonSchema;
      }
      assert.ok(String(init.body).includes(image));
      assert.equal(schema.properties.count.type, 'integer');
      return Response.json(response);
    },
  });
  const { turn, logger } = capture();
  const result = await createAgent({ model, logger }).run('Number of seats?', { files, output });
  assert.deepEqual(result.output, { count: 4 }, model.provider);
  assert.equal(calls, 1);
  assert.equal(turn.totalTokens, 7);
}

// Exercise the provider serializer, including distinct files of the same type.
{
  const model = createGoogleGenerativeAI({
    apiKey: 'local',
    async fetch(_, init) {
      const parts = JSON.parse(String(init.body)).contents[0].parts;
      assert.deepEqual(
        parts.slice(1).map(p => p.inlineData),
        [
          { mimeType: 'audio/wav', data: 'YQ==' },
          { mimeType: 'audio/wav', data: 'Yg==' },
          { mimeType: 'application/pdf', data: 'Yw==' },
        ],
      );
      return Response.json(responses.at(-1)[1]);
    },
  })('gemini-2.5-flash');
  const result = await createAgent({ model }).run('Compare', {
    files: [
      new File(['a'], 'a.wav', { type: 'audio/wav' }),
      new Blob(['b'], { type: 'audio/wav' }),
      new File(['c'], 'c.pdf', { type: 'application/pdf' }),
    ],
    output,
  });
  assert.deepEqual(result.output, { count: 4 });
}

// Run the full lookup through each model transport.
const usage = { input_tokens: 2, output_tokens: 1, total_tokens: 3 };
const request = { type: 'function_call', id: 'fc_test', call_id: 'c', name: 'tables', arguments: '{"guests":4}' };
const answer = {
  type: 'message',
  id: 'm',
  role: 'assistant',
  content: [{ type: 'output_text', text: '20000', annotations: [] }],
};
function generate(body) {
  assert.equal(body.parallel_tool_calls, undefined);
  assert.ok(body.tools.some(t => t.name === 'tables'));
  const complete = body.input.some(x => x.type === 'function_call_output');
  return { output: [complete ? answer : request], usage };
}
async function lookup(model) {
  calls.length = 0;
  const { turn, logger } = capture();
  const result = await createAgent({ model, logger, tools: { tables } }).run('A table for four?');
  assert.equal(result.status, 'completed');
  assert.deepEqual(calls, [4]);
  assert.equal(result.output, '20000');
  assert.equal(turn.totalTokens, 6);
  assert.equal(result.usage.totalTokens, 6);
  assert.equal(result.usage.requests, 2);
  assert.equal(turn.finishReason, 'completed');
}
const model = createOpenAI({
  apiKey: 'local',
  async fetch(url, init) {
    assert.ok(url.endsWith('/v1/responses'));
    const body = JSON.parse(init.body);
    return Response.json(generate(body));
  },
})('gpt-4.1');
await lookup(model);

// Large output hints may be omitted before sending. The callable still validates the full result.
{
  const find = tool({
    description: 'Find a booking',
    inputSchema: z.strictObject({ id: z.string() }),
    outputSchema: z.strictObject({ guests: z.int().describe('x'.repeat(65536)) }),
    execute: () => ({ guests: 'invalid' }),
  });
  let requests = 0;
  const local = createOpenAI({
    apiKey: 'local',
    async fetch(_, init) {
      requests++;
      const [entry] = JSON.parse(init.body).tools;
      assert.equal(entry.description, 'Find a booking');
      assert.deepEqual(entry.parameters.required, ['id']);
      return Response.json({ output: [answer], usage });
    },
  })('gpt-4.1');
  await createAgent({ model: local, tools: { find } }).run('Find a booking');
  assert.equal(requests, 1);
  await assert.rejects(find({ id: '1' }));
}

// Text-only transports must distinguish a literal string from the value it resembles.
for (const [value, next] of [
  ['12', 12],
  ['false', false],
  ["'12'", 12],
  ['', null],
  ['{"seat":"窓側"}', { seat: '窓側' }],
  ['{ "seat": "窓側" }\n', null],
]) {
  let count = 0;
  const readSeat = {
    description: 'Read seat',
    inputSchema: z.object({}),
    execute: () => (count++ === 0 ? value : next),
  };
  const seat = tool({ ...readSeat, outputSchema: z.json() });
  const details = tool({ ...readSeat, outputSchema: z.json().describe('Seat label and row') });
  const sent = [];
  const local = createOpenAI({
    apiKey: 'local',
    async fetch(_, init) {
      sent.push(JSON.parse(init.body));
      return Response.json({
        output: [sent.length % 2 ? { ...request, name: 'seat', arguments: '{}' } : answer],
        usage,
      });
    },
  })('gpt-4.1');
  const storage = memoryStorage();
  const agent = createAgent({ model: local, tools: { seat, details, tables } });
  const { threadId } = await agent.run('Which seat?', { storage });
  await agent.run('Check again', { storage, threadId });
  const label = `'${value}'`;
  assert.deepEqual(
    sent.slice(1).map(body => body.input.filter(i => i.type === 'function_call_output').map(i => i.output)),
    [[label], [label], [label, JSON.stringify(next)]],
  );
  assert.equal(sent[0].tools.find(t => t.name === 'seat').description, 'Read seat');
  assert.match(sent[0].tools.find(t => t.name === 'details').description, /Seat label and row/);
  assert.match(sent[0].tools.find(t => t.name === 'tables').description, /totalJPY/);
}

// Removing the default dialect marker must leave every constraint of an exclusive union in place.
{
  let sent;
  const local = createOpenAI({
    apiKey: 'local',
    async fetch(_, init) {
      sent = JSON.parse(init.body);
      return Response.json({ output: [answer], usage });
    },
  })('gpt-4.1');
  const output = z.xor([
    z.strictObject({ status: z.string() }),
    z.strictObject({ status: z.string(), receipt: z.string() }),
  ]);
  const find = tool({
    description: 'Find',
    inputSchema: z.object({ day: z.iso.date(), seats: z.int() }),
    outputSchema: output,
    execute: () => ({ status: 'paid' }),
  });
  await createAgent({ model: local, tools: { find } }).run('Find a payment');
  const { $schema, ...constraints } = z.toJSONSchema(output);
  assert.equal($schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(sent.tools[0].description, `Find\nOutput: ${JSON.stringify(constraints)}`);
  // Zod describes inputs as draft-07, which is not the default dialect.
  const input = z.toJSONSchema(z.object({ day: z.iso.date(), seats: z.int() }), { target: 'draft-07', io: 'input' });
  assert.deepEqual(sent.tools[0].parameters, { ...input, additionalProperties: false });
}

// A draft is private even when the provider returns it alongside the final answer.
function message(phase, text) {
  return { ...answer, id: phase, phase, status: 'completed', content: [{ ...answer.content[0], text }] };
}

const responseModels = [undefined, 'azure'].map(name => opts => createOpenAI({ ...opts, name }).responses('gpt-4.1'));
for (const connect of responseModels) {
  const output = [message('commentary', '{"guests":4}'), message('final_answer', 'How many?')];
  const response = { status: 'completed', output, usage };
  const model = connect({
    apiKey: 'local',
    async fetch(_, init) {
      if (!JSON.parse(init.body).stream) return Response.json(response);
      // Responses can identify commentary only when the output item closes.
      const frames = [];
      for (const [output_index, item] of output.entries()) {
        const { id, content } = item;
        frames.push(
          { type: 'response.output_item.added', output_index, item: { type: 'message', id } },
          { type: 'response.output_text.delta', output_index, item_id: id, delta: content[0].text },
          { type: 'response.output_item.done', output_index, item },
        );
      }
      frames.push({ type: 'response.completed', response });
      return new Response(frames.map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join(''), {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    },
  });
  const agent = createAgent({ model });
  const storage = memoryStorage();
  const reply = await agent.run('Find a table.', { storage });
  assert.equal(reply.output, 'How many?', model.provider);
  assert.equal((await storage.load(reply.threadId)).messages.at(-1).content, 'How many?');
  const streamed = agent.stream('Find a table.', { storage });
  assert.deepEqual(await Array.fromAsync(streamed.stream), [
    { type: 'progress', stage: 'generate' },
    { type: 'text', text: 'How many?' },
  ]);
  const result = await streamed.result;
  assert.equal(result.output, 'How many?');
  assert.equal((await storage.load(result.threadId)).messages.at(-1).content, 'How many?');
}

const workers = workersProvider(
  {
    async run(id, body, { gateway }) {
      assert.equal(gateway.id, 'demo');
      assert.ok(gateway.skipCache && !gateway.collectLog);
      assert.equal(id, 'openai/gpt-4.1');
      assert.equal(body.store, false);
      return Response.json(generate(body));
    },
  },
  'demo',
  'gpt-4.1',
);
// A transient import failure must not poison this provider for later requests.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@ai-sdk/openai') throw new Error('Unavailable provider');
    return next(specifier, context);
  },
});
try {
  await assert.rejects(workers.doGenerate({ prompt: [] }), /Unavailable provider/);
} finally {
  hook.deregister();
}
await lookup(workers);

// Each provider's parallel calls must all run, buffered or streamed, and return every result.
{
  const frames = list =>
    new Response(list.map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join(''), {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  const guests = [4, 6];
  const args = n => JSON.stringify({ guests: n });
  const fnCall = n => ({ type: 'function_call', id: 'fc' + n, call_id: 'c' + n, name: 'tables', arguments: args(n) });
  const chatCall = (n, index) => ({
    index,
    id: 'c' + n,
    type: 'function',
    function: { name: 'tables', arguments: args(n) },
  });
  const geminiBody = parts => ({
    candidates: [{ index: 0, content: { role: 'model', parts }, finishReason: 'STOP' }],
  });
  const geminiCalls = guests.map(n => ({ functionCall: { name: 'tables', args: { guests: n } } }));
  const toolUse = n => ({ type: 'tool_use', id: 'c' + n, name: 'tables', input: { guests: n } });
  const claude = (content, stop_reason) => ({
    type: 'message',
    id: 'msg',
    model: 'claude-sonnet-4-6',
    role: 'assistant',
    content,
    stop_reason,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
  const transports = {
    responses: {
      connect: fetch => createOpenAI({ apiKey: 'local', fetch }).responses('gpt-4.1'),
      call(stream) {
        const output = guests.map(fnCall);
        const response = { status: 'completed', output, usage };
        if (!stream) return Response.json(response);
        return frames([
          ...output.flatMap((item, output_index) => [
            { type: 'response.output_item.added', output_index, item: { ...item, arguments: '' } },
            { type: 'response.function_call_arguments.delta', output_index, item_id: item.id, delta: item.arguments },
            { type: 'response.output_item.done', output_index, item: { ...item, status: 'completed' } },
          ]),
          { type: 'response.completed', response },
        ]);
      },
      results: body => body.input.filter(i => i.type === 'function_call_output').length,
    },
    chat: {
      connect: fetch => createOpenAI({ apiKey: 'local', fetch }).chat('gpt-4.1'),
      call(stream) {
        const tool_calls = guests.map(chatCall);
        const report = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
        const message = { role: 'assistant', content: null, tool_calls };
        if (!stream)
          return Response.json({ choices: [{ index: 0, message, finish_reason: 'tool_calls' }], usage: report });
        return frames([
          ...tool_calls.map(call => ({ choices: [{ index: 0, delta: { tool_calls: [call] } }] })),
          { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
          { choices: [], usage: report },
        ]);
      },
      results: body => body.messages.filter(m => m.role === 'tool').length,
    },
    anthropic: {
      connect: fetch => createAnthropic({ apiKey: 'local', fetch })('claude-sonnet-4-6'),
      call(stream) {
        if (!stream) return Response.json(claude(guests.map(toolUse), 'tool_use'));
        return frames([
          { type: 'message_start', message: claude([], null) },
          ...guests.flatMap((n, index) => [
            { type: 'content_block_start', index, content_block: { ...toolUse(n), input: {} } },
            { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: args(n) } },
            { type: 'content_block_stop', index },
          ]),
          { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 1 } },
          { type: 'message_stop' },
        ]);
      },
      results: body => body.messages.flatMap(m => m.content).filter(c => c.type === 'tool_result').length,
    },
    google: {
      connect: fetch => createGoogleGenerativeAI({ apiKey: 'local', fetch })('gemini-2.5-flash'),
      call: stream => (stream ? frames([geminiBody(geminiCalls)]) : Response.json(geminiBody(geminiCalls))),
      results: body => body.contents.flatMap(c => c.parts).filter(p => p.functionResponse).length,
    },
  };
  for (const [name, { connect, call, results }] of Object.entries(transports))
    for (const stream of [false, true]) {
      calls.length = 0;
      let requests = 0;
      const model = connect(async (_, init) => {
        const body = JSON.parse(init.body);
        if (++requests === 1) return call(stream);
        assert.equal(results(body), 2, name);
        assert.equal(requests, 2, name);
        // Ending the turn here keeps each provider's answer format out of this check.
        throw new Error('answered');
      });
      const agent = createAgent({ model, tools: { tables } });
      const run = stream ? agent.stream('Tables for four and six?').result : agent.run('Tables for four and six?');
      await assert.rejects(run, /answered/, name + ' ' + stream);
      assert.deepEqual(calls, guests, name + ' ' + stream);
    }
}

// Verify conflicting evidence even when an adapter returns a single, well-formed V4 call.
{
  const writes = [];
  const book = tool({
    id: 'booking.create',
    description: 'Book a table',
    inputSchema: z.object({
      guests: z.int().default(2),
      seats: z.array(z.int()).optional(),
      rooms: z.array(z.object({})).optional(),
      note: z.string().optional(),
      notes: z.array(z.string()).optional(),
    }),
    outputSchema: z.number(),
    preview: assert.fail,
    execute({ guests, seats, rooms, note, notes }) {
      writes.push(notes ?? rooms ?? (seats ? { seats, note } : guests));
      return 1;
    },
  });
  const call = { index: 0, id: 'a', type: 'function', function: { name: 'book', arguments: '{"guests":4}' } };
  const choice = { index: 0, delta: { tool_calls: [call] } };
  const finish = { index: 0, delta: {}, finish_reason: 'tool_calls' };
  const begin = { index: 0, delta: { tool_calls: [{ ...call, function: { name: 'book', arguments: '{"guests":' } }] } };
  const end = (index, id) => ({ index: 0, delta: { tool_calls: [{ index, id, function: { arguments: '4}' } }] } });
  const chatUsage = { choices: [], usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } };
  const diagnostics = capture();
  async function booking(connect, payload, question = 'Book for 4', tools = { book }) {
    const stream = Array.isArray(payload);
    let requests = 0;
    const model = connect({
      apiKey: 'offline',
      async fetch() {
        assert.equal(++requests, 1);
        if (!stream) return Response.json(payload);
        return new Response(
          payload.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') +
            (connect === chat ? 'data: [DONE]\n\n' : ''),
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
    });
    const agent = createAgent({ model, tools, version: '1', logger: diagnostics.logger });
    const options = { storage: memoryStorage(), newThreadId: crypto.randomUUID(), preview: false };
    try {
      return await (stream ? agent.stream(question, options).result : agent.run(question, options));
    } catch (error) {
      assert.equal(await options.storage.load(options.newThreadId), undefined);
      throw error;
    }
  }
  const [[openai], [chat], [anthropic], [google]] = responses;
  const two = '{"guests":2}';
  const legacy = { function_call: { name: 'book', arguments: two } };
  const chatCall = finish_reason => ({
    choices: [{ index: 0, message: { role: 'assistant', ...choice.delta }, finish_reason }],
    usage: chatUsage.usage,
  });
  async function reject(connect, payload, question, tools) {
    const error = Array.isArray(payload) ? /Incomplete model stream/ : /Incomplete model response/;
    await assert.rejects(booking(connect, payload, question, tools), error);
    assert.deepEqual(writes, []);
  }
  function chatStream(steps) {
    return [...steps.map(item => ({ choices: [item] })), chatUsage];
  }
  for (const steps of [
    [choice, { ...finish, finish_reason: 'stop' }, finish],
    [finish, choice],
    [choice, { ...finish, index: 1 }],
    [begin, end(0, 'b'), finish],
    [begin, end(1), finish],
    [begin, end(1, 'a'), finish],
    [begin, end(-1), finish],
    [begin, end(0.5), finish],
    [choice, { index: 0, delta: legacy }, finish],
    [choice, { ...finish, finish_reason: 'function_call' }],
    [{ index: 0, delta: { refusal: 'Cannot book' } }, choice, finish],
    [choice, { index: 0, delta: { refusal: 'Cannot book' } }, { ...finish, finish_reason: 'function_call' }],
  ]) {
    await reject(chat, chatStream(steps));
  }
  assert.equal((await booking(chat, chatStream([choice, finish]))).status, 'executed');
  assert.equal((await booking(chat, chatStream([begin, end(0), finish]))).status, 'executed');
  assert.equal((await booking(chat, chatCall('tool_calls'))).status, 'executed');
  assert.deepEqual(writes, [4, 4, 4]);
  writes.length = 0;
  await reject(chat, [
    { id: 'a', choices: [choice] },
    { id: 'b', choices: [finish] },
  ]);
  await reject(chat, chatCall('function_call'));
  const stopped = { ...finish, finish_reason: 'stop' };
  const answerOnly = { content: 'Reserved' };
  const buffered = message => ({
    choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason: 'stop' }],
    usage: chatUsage.usage,
  });
  assert.equal((await booking(chat, buffered(answerOnly))).output, 'Reserved');
  assert.equal((await booking(chat, chatStream([{ index: 0, delta: answerOnly }, stopped]))).output, 'Reserved');
  const unfinished = buffered(answerOnly);
  unfinished.choices[0].finish_reason = null;
  await reject(chat, unfinished);
  assert.equal(diagnostics.turn.totalTokens, 3);
  await reject(chat, buffered({ ...answerOnly, ...legacy }));
  await reject(chat, chatStream([{ index: 0, delta: { ...answerOnly, ...legacy } }, stopped]));
  await reject(chat, {
    choices: [{ index: 0, message: { role: 'assistant', ...choice.delta, ...legacy }, finish_reason: 'tool_calls' }],
    usage: chatUsage.usage,
  });

  // The last Responses event can contradict a complete item with the same call ID.
  const item = { ...request, name: 'book', status: 'completed' };
  const body = { id: 'res', status: 'completed', output: [item], usage };
  const created = { type: 'response.created', response: { id: body.id, created_at: 1711450000, model: 'gpt-4.1' } };
  const added = {
    type: 'response.output_item.added',
    output_index: 0,
    item: { ...item, arguments: '', status: 'in_progress' },
  };
  const delta = {
    type: 'response.function_call_arguments.delta',
    output_index: 0,
    item_id: item.id,
    delta: item.arguments,
  };
  const args = {
    type: 'response.function_call_arguments.done',
    output_index: 0,
    item_id: item.id,
    arguments: item.arguments,
    name: item.name,
  };
  const done = { type: 'response.output_item.done', output_index: 0, item };
  const completed = { type: 'response.completed', response: body };
  const incomplete = { ...item, status: 'incomplete' };
  const refusal = { ...answer, content: [{ type: 'refusal', refusal: 'Cannot book' }] };
  const refused = { ...body, output: [item, refusal] };
  const early = { ...created.response, output: [{ ...item, arguments: two }] };
  const initial = value => ({ ...added, item: { ...added.item, arguments: value } });
  for (const connect of responseModels) {
    const changedId = { ...completed, response: { ...body, output: [{ ...item, id: 'fc_other' }] } };
    await reject(connect, [created, added, delta, done, changedId]);
  }
  await reject(
    openai,
    [created, added, delta, args, done, { ...completed, response: { ...body, output: [{ ...item, arguments: two }] } }],
    'Book for 2',
  );
  for (const frames of [
    [{ ...created, response: early }, added, delta, done, completed],
    [created, { type: 'response.in_progress', response: early }, added, delta, done, completed],
    [created, added, delta, done, { ...completed, response: refused }],
    [created, added, delta, done, { type: 'response.output_item.done', output_index: 1, item: refusal }, completed],
    [
      created,
      added,
      delta,
      done,
      { type: 'response.refusal.delta', output_index: 1, item_id: 'm', content_index: 0, delta: 'Cannot book' },
      completed,
    ],
    [created, initial(two), delta, args, done, completed],
    [created, { ...delta, delta: two }, added, delta, args, done, completed],
    [created, { ...delta, delta: two }, added, args, done, completed],
    [{ ...created, response: { ...created.response, status: 'failed' } }, added, delta, args, done, completed],
    [created, { ...added, item: { ...added.item, status: 'incomplete' } }, delta, args, done, completed],
    [created, added, delta, { ...args, arguments: two }, done, completed],
    [created, added, delta, { ...args, arguments: two }, args, done, completed],
    [created, added, delta, completed, done, completed],
    [created, added, { ...delta, item_id: 'other' }, done, completed],
    [created, added, delta, done, { ...completed, response: { ...body, id: 'other' } }],
    [created, added, delta, { ...done, item: incomplete }, completed],
    [created, added, delta, done, { ...completed, response: { status: 'incomplete' } }],
    [created, added, delta, done, { type: 'response.incomplete', response: { ...body, status: 'incomplete' } }],
  ])
    await reject(openai, frames);
  await reject(openai, { ...body, output: [incomplete] });
  await reject(openai, { ...body, status: 'incomplete' });
  await reject(openai, refused);
  await reject(openai, { ...body, incomplete_details: { reason: 'other' } });

  // Even a text-only stream can be truncated or omit a final tool call.
  const textBody = { ...body, output: [answer] };
  const draft = [
    created,
    { ...added, item: { ...answer, content: [] } },
    { type: 'response.output_text.delta', item_id: answer.id, output_index: 0, content_index: 0, delta: '20000' },
    { ...done, item: answer },
  ];
  const question = 'Price for four?';
  const textEnd = { ...completed, response: textBody };
  const short = { ...answer, content: [{ ...answer.content[0], text: '200' }] };
  const summarized = output => ({ ...completed, response: { ...textBody, output } });
  const partRef = { item_id: answer.id, content_index: 0, output_index: 0 };
  const textDone = { ...partRef, type: 'response.output_text.done', text: '20000' };
  const partDone = { ...partRef, type: 'response.content_part.done', part: answer.content[0] };
  assert.equal((await booking(openai, textBody, question, {})).output, '20000');
  assert.equal((await booking(openai, [...draft, textEnd], question, {})).output, '20000');
  const confirmed = [created, draft[1], draft[2], textDone, partDone, draft[3], textEnd];
  assert.equal((await booking(openai, confirmed, question, {})).output, '20000');
  // Some compatible providers keep output_index stable while rotating the message ID.
  const rotated = [
    { ...draft[1], item: { ...draft[1].item, id: 'mA' } },
    { ...draft[2], item_id: 'mB' },
    { ...textDone, item_id: 'mB' },
  ];
  assert.equal((await booking(openai, [created, ...rotated, draft[3], textEnd], question, {})).output, '20000');
  const multi = {
    ...answer,
    phase: 'final_answer',
    content: ['20', '000'].map(text => ({ ...answer.content[0], text })),
  };
  const pieces = multi.content.flatMap((part, content_index) => [
    { ...partRef, type: 'response.content_part.added', content_index, part: { ...part, text: '' } },
    { ...draft[2], content_index, delta: part.text },
    { ...textDone, content_index, text: part.text },
    { ...partDone, content_index, part },
  ]);
  const multipart = [
    created,
    { ...added, item: { ...multi, content: [] } },
    ...pieces,
    { ...done, item: multi },
    summarized([multi]),
  ];
  assert.equal((await booking(openai, multipart, question, {})).output, '20000');
  const compact = multipart.filter(chunk => !chunk.type.startsWith('response.content_part.'));
  assert.equal((await booking(openai, compact, question, {})).output, '20000');
  const commentary = { ...answer, id: 'draft', phase: 'commentary' };
  const preamble = [
    created,
    { ...added, item: { ...commentary, content: [] } },
    { ...draft[2], item_id: commentary.id },
    { ...done, item: commentary },
  ];
  const visible = [...rotated, draft[3]].map(chunk => ({ ...chunk, output_index: 1 }));
  assert.equal(
    (await booking(openai, [...preamble, ...visible, summarized([commentary, answer])], question, {})).output,
    '20000',
  );
  // A reported output limit leaves correction and the step budget to the shared turn.
  const limited = { ...body, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } };
  for (const [maxSteps, partial] of [
    [1, incomplete],
    [2, short],
  ]) {
    let requests = 0;
    const model = openai({
      apiKey: 'offline',
      async fetch() {
        return Response.json(++requests === 1 ? { ...limited, output: [partial] } : textBody);
      },
    });
    const agent = createAgent({ model, tools: { book }, version: '1', limits: { maxSteps } });
    const storage = memoryStorage(),
      newThreadId = crypto.randomUUID();
    const result = agent.run(question, { storage, newThreadId, preview: false });
    if (maxSteps === 1) {
      await assert.rejects(result, { name: 'AgentError', reason: 'max_steps' });
      assert.equal(await storage.load(newThreadId), undefined);
    } else {
      assert.equal((await result).output, '20000');
      assert.deepEqual(
        (await storage.load(newThreadId)).messages.map(m => m.content),
        [question, '20000'],
      );
    }
    assert.equal(requests, maxSteps);
    assert.deepEqual(writes, []);
  }
  await reject(openai, { ...limited, status: 'completed' });
  await reject(openai, { ...limited, output: [incomplete, refusal] });
  for (const payload of [
    { ...textBody, status: 'failed' },
    { ...textBody, status: 'incomplete' },
    { ...textBody, output: [{ ...answer, status: 'incomplete' }] },
    [created, draft[1], { ...draft[2], delta: '200' }, draft[3], textEnd],
    [created, rotated[0], rotated[1], { ...rotated[2], text: '200' }, draft[3], textEnd],
    [created, ...rotated, { ...done, item: short }, textEnd],
    compact.map(chunk =>
      chunk.type === 'response.output_text.done' && chunk.content_index === 1 ? { ...chunk, text: '00' } : chunk,
    ),
    [created, draft[1], draft[2], { ...textDone, text: '200' }, draft[3], textEnd],
    [created, draft[1], draft[2], { ...partDone, part: short.content[0] }, draft[3], textEnd],
    [created, draft[1], draft[2], { ...done, item: short }, textEnd],
    [...draft, summarized([short])],
    [...draft, summarized([refusal])],
    [...draft, summarized([])],
    [...draft, completed],
    [...draft, { type: 'response.incomplete', response: { ...textBody, status: 'incomplete' } }],
  ])
    await reject(openai, payload, question, {});

  const part = { functionCall: { id: 'c', name: 'book', args: { guests: 4 } } };
  const gemini = (parts, finishReason, index = 0) => ({ index, content: { role: 'model', parts }, finishReason });
  const start = { responseId: 'res', candidates: [gemini([part])] };
  const stop = { responseId: 'res', candidates: [gemini([], 'STOP')] };
  const partial = { functionCall: { name: 'book', partialArgs: [{ jsonPath: '$.guests', numberValue: 4 }] } };
  const frame = (functionCall, reason = 'STOP') => ({
    responseId: 'res',
    candidates: [gemini([{ functionCall }], reason)],
  });
  const first = frame({ name: 'book', id: 'c', willContinue: true }, null);
  const last = id => frame({ id, partialArgs: partial.functionCall.partialArgs });
  const fragment = arg => frame({ id: 'c', partialArgs: [arg] });
  const seats = second => [
    { jsonPath: '$.seats[0]', numberValue: 4 },
    { jsonPath: '$.seats[' + second + ']', numberValue: 2 },
  ];
  const rooms = (index, start = '{}', end = start) =>
    frame({ partialArgs: [{ jsonPath: '$.rooms[0]' + start }, { jsonPath: '$.rooms[' + index + ']' + end }] });
  const note = (stringValue, willContinue) => ({ jsonPath: '$.note', stringValue, willContinue });
  const splitNote = frame({ partialArgs: [note('Near ', true)] }, null);
  const firstNote = frame({ partialArgs: [{ ...note('Window', true), jsonPath: '$.notes[0]' }] }, null);
  for (const payload of [
    [first, firstNote, fragment({ jsonPath: '$.notes.1' })],
    [first, rooms(2)],
    [first, rooms(2, '')],
    [first, rooms(2, '{}', '')],
    [first, splitNote, frame({})],
    [first, splitNote, frame({ partialArgs: [] })],
    [first, splitNote, frame({ partialArgs: [{ jsonPath: '$.note', willContinue: true }] }, null), frame({})],
    [first, splitNote, last('c')],
    [first, fragment({ jsonPath: '$.guests', numberValue: 4, boolValue: false })],
    [first, fragment({ jsonPath: '$', numberValue: 4 })],
    [first, fragment({ jsonPath: '$.guests[1]', numberValue: 4 })],
    [first, fragment({ jsonPath: '$.guests[-1]', numberValue: 4 })],
    [first, frame({ partialArgs: [...partial.functionCall.partialArgs, { jsonPath: '$.guests[]' }] })],
    [first, frame({ partialArgs: seats(2) })],
    [start, last('c')],
    [first, last('c'), frame({ ...part.functionCall, id: 'd' })],
    [start, frame({ id: 'c', willContinue: true })],
    [first, last('other')],
    [frame({ ...part.functionCall, partialArgs: partial.functionCall.partialArgs })],
    [start, { ...stop, responseId: 'other' }],
    [start, { candidates: [gemini([], 'STOP', 1)] }],
    [{ candidates: [gemini([part], 'SAFETY')] }, stop],
    { candidates: [gemini([part], 'STOP'), gemini([part], 'STOP', 1)] },
    { candidates: [gemini([{ ...part, thought: true }], 'STOP')] },
    { candidates: [gemini([partial], 'STOP')] },
    { candidates: [gemini([{ functionCall: { name: 'book', willContinue: true } }], 'STOP')] },
    { candidates: [gemini([part], 'STOP')], promptFeedback: { blockReason: 'SAFETY' } },
  ])
    await reject(google, payload);

  // A split string is one value. An array terminator does not add a value.
  const dotted = [first, firstNote, fragment({ jsonPath: '$.notes.0' })];
  assert.equal((await booking(google, dotted, 'Reserve by the window')).status, 'executed');
  const details = [
    first,
    frame({ partialArgs: [...seats(1), { jsonPath: '$.seats[]' }, note('Near ', true)] }, null),
    fragment(note('the window', false)),
  ];
  assert.equal((await booking(google, details, 'Reserve seats 4 and 2 near the window')).status, 'executed');
  for (const pair of [rooms(1), rooms(1, ''), rooms(1, '{}', '')])
    assert.equal((await booking(google, [first, pair], 'Book two rooms')).status, 'executed');
  const terminated = [
    first,
    frame({ partialArgs: [...seats(1), note('Window', true)] }, null),
    fragment({ jsonPath: '$.note' }),
  ];
  assert.equal((await booking(google, terminated, 'Reserve seats 4 and 2 by the window')).status, 'executed');
  assert.deepEqual(writes, [
    ['Window'],
    { seats: [4, 2], note: 'Near the window' },
    [{}, {}],
    [{}, {}],
    [{}, {}],
    { seats: [4, 2], note: 'Window' },
  ]);
  writes.length = 0;

  const message = {
    type: 'message_start',
    message: {
      id: 'msg',
      model: 'claude-sonnet-4-6',
      role: 'assistant',
      content: [],
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  };
  const block = {
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'tool_use', id: 'c', name: 'book', input: { guests: 4 } },
  };
  const blockEnd = { type: 'content_block_stop', index: 0 };
  const reason = stop_reason => ({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 3 } });
  const close = { type: 'message_stop' };
  const inputDelta = partial_json => ({
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'input_json_delta', partial_json },
  });
  const finishTool = reason('tool_use');
  const repeated = {
    ...message,
    message: { ...message.message, content: [{ ...block.content_block, input: { guests: 2 } }] },
  };
  for (const events of [
    [message, block, blockEnd, repeated, finishTool, close],
    [{ ...message, message: { ...message.message, stop_reason: 'refusal' } }, block, blockEnd, finishTool, close],
    [message, block, { ...inputDelta(two), index: 1 }, blockEnd, finishTool, close],
    [message, block, blockEnd, reason('refusal'), finishTool, close],
    [message, inputDelta(two), block, blockEnd, finishTool, close],
    [message, block, blockEnd, inputDelta(two), finishTool, close],
    [message, finishTool, block, blockEnd, close],
    [message, block, finishTool, blockEnd, close],
  ])
    await reject(anthropic, events);

  const emptyBlock = { ...block, content_block: { ...block.content_block, input: {} } };
  const split = [emptyBlock, inputDelta('{"guests":'), inputDelta('4}')];
  const resumed = {
    ...message,
    message: { ...message.message, content: [block.content_block], stop_reason: 'tool_use' },
  };
  assert.equal((await booking(anthropic, [resumed, close])).status, 'executed');
  for (const events of [[block], split])
    assert.equal((await booking(anthropic, [message, ...events, blockEnd, finishTool, close])).status, 'executed');
  assert.equal((await booking(google, [start, stop])).status, 'executed');
  assert.equal((await booking(google, [{ candidates: [gemini([partial], 'STOP')] }])).status, 'executed');
  assert.equal(
    (await booking(openai, [created, added, delta, { ...args, arguments: '{ "guests": 4 }' }, done, completed])).status,
    'executed',
  );
  assert.deepEqual(writes, [4, 4, 4, 4, 4, 4]);
  writes.length = 0;
  for (const frames of [
    [{ ...created, response: { ...created.response, output: [item] } }, added, delta, done, completed],
    [created, initial('{ "guests": 4 }'), delta, args, done, completed],
    [created, initial('{"guests":'), { ...delta, delta: '4}' }, args, done, completed],
  ])
    assert.equal((await booking(openai, frames)).status, 'executed');
  for (const id of ['c', undefined]) assert.equal((await booking(google, [first, last(id)])).status, 'executed');
  assert.deepEqual(writes, [4, 4, 4, 4, 4]);
}
