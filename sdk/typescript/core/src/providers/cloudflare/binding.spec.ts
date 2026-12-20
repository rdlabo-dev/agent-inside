import { expect, it, vi } from 'vitest';
import { workersProvider } from './binding.js';

it('honors the generation timeout and sends gateway settings only to Workers', async () => {
  const run = vi.fn(async () => ({ usage: { total_tokens: 5 } }));
  const settings = () => ({ effort: 'low' as const, maxOutputTokens: 1200 });
  const provider = workersProvider({ run }, 'gw', { models, settings, timeoutMs: 4000 })(models);
  expect(await provider.transport(query)).toMatchObject({ tokens: 5 });
  expect(run).toHaveBeenCalledWith(
    'openai/small',
    expect.objectContaining({ reasoning: { effort: 'low' }, max_output_tokens: 1200 }),
    { gateway: { id: 'gw', skipCache: true, collectLog: false, requestTimeoutMs: 4000 } },
  );
  expect(() => workersProvider({ run }, 'gw', { models, timeoutMs: 500 })).toThrow();
  expect(() => workersProvider({ run }, 'gw', { models, ...settings, deadlineMs: 1 } as never)).toThrow(
    /limits.timeoutMs/,
  );
  expect(run).toHaveBeenCalledTimes(1);
});

const models = { routine: 'small', reasoning: 'middle', advanced: 'large' };
const query = { model: 'small', input: [], tools: [] };

it('keeps concurrent stream and JSON charges separate', async () => {
  const provider = workersProvider(
    {
      async run(_model: string, body: Record<string, unknown>) {
        const response = { usage: { total_tokens: 5, cost: body.stream ? 0.02 : 0.01 } };
        const headers = { 'cf-aig-log-id': body.stream ? 'stream' : 'json' };
        return body.stream
          ? new Response('data: ' + JSON.stringify({ type: 'response.completed', response }) + '\n\n', {
              headers,
            })
          : Response.json({ success: true, result: response }, { headers });
      },
    },
    'gw',
    { models },
  );
  if (typeof provider !== 'function') throw Error('Expected a model factory');
  const { transport } = provider(models);
  const [stream, json] = await Promise.all([transport(query, async () => {}), transport(query)]);
  expect(stream.cost).toBe(0.02);
  expect(json.cost).toBe(0.01);
});

it('preserves zero and never guesses an unreported charge', async () => {
  for (const id of ['free', 'missing', 'wrong', '']) {
    const provider = workersProvider(
      {
        async run() {
          return Response.json(
            { usage: { total_tokens: 3, cost: id === 'free' ? 0 : -1 } },
            { headers: { 'cf-aig-log-id': id } },
          );
        },
      },
      'gw',
      { models },
    );
    if (typeof provider !== 'function') throw Error('Expected a model factory');
    const sample = await provider(models).transport(query);
    expect(sample.tokens).toBe(3);
    expect(sample.cost).toBe(id === 'free' ? 0 : undefined);
  }
});

it('consumes cross-realm Workers binding responses for both classification and generation', async () => {
  const provider = workersProvider(
    {
      async run(model: string, body) {
        expect(model).toBe('openai/small');
        const result =
          (body.tool_choice as { name?: string })?.name === 'decide'
            ? {
                status: 'completed',
                output: [
                  {
                    type: 'function_call',
                    name: 'decide',
                    arguments: JSON.stringify({ review: { choice: 'accept' } }),
                  },
                ],
                usage: { total_tokens: 6 },
              }
            : { usage: { total_tokens: 7 } };
        return { ok: true, headers: { get: () => null }, json: async () => ({ result }) };
      },
    },
    'gw',
    { models },
  )(models);
  expect(
    await provider.decide({
      state: { question: '?', hasPriorContext: false },
      questions: { review: { type: 'choice', instructions: 'Review this call', criteria: { accept: 'Allowed' } } },
    }),
  ).toMatchObject({
    answers: { review: { type: 'choice', choice: 'accept' } },
    tokens: 6,
  });
  expect(await provider.transport(query)).toMatchObject({ tokens: 7 });
});

it('preserves retry-after and context errors across the Workers binding', async () => {
  const run = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'retry-after': '0.25' } }))
    .mockResolvedValueOnce(Response.json({ error: { code: 'context_length_exceeded' } }, { status: 400 }));
  const provider = workersProvider({ run }, 'gw', { models })(models);
  await expect(provider.transport(query)).resolves.toMatchObject({
    status: 'unavailable',
    reason: 'rate_limit',
    retryAfterMs: 250,
  });
  await expect(provider.transport(query)).resolves.toMatchObject({
    status: 'unavailable',
    reason: 'context_length_exceeded',
  });
});

it.each(['failed', 'incomplete', 'partial', 'stream', 'http', 'free'])(
  'keeps reported usage on failure: %s',
  async kind => {
    const provider = workersProvider(
      {
        async run() {
          const headers = { 'cf-aig-log-id': kind };
          const response = {
            status: kind === 'partial' ? 'completed' : kind === 'incomplete' ? 'incomplete' : 'failed',
            usage: {
              input_tokens: 12,
              ...(kind === 'partial' ? {} : { total_tokens: 15 }),
              ...(kind === 'free' ? { cost: 0 } : {}),
            },
          };
          return kind === 'stream'
            ? new Response('data: ' + JSON.stringify({ type: 'response.failed', response }) + '\n\n', {
                headers,
              })
            : Response.json(response, { headers, status: kind === 'http' ? 503 : 200 });
        },
      },
      'gw',
      { models },
    )(models);
    const result = await provider.transport(query, kind === 'stream' ? async () => {} : undefined);
    expect(result).toMatchObject({ status: 'unavailable', tokens: kind === 'partial' ? 12 : 15 });
    expect(result.cost).toBe(kind === 'free' ? 0 : undefined);
  },
);

it('combines the connection, model and run caps', async () => {
  const run = vi.fn().mockResolvedValue({ usage: { total_tokens: 1 } });
  const client = workersProvider({ run }, 'gw', {
    models,
    maxOutputTokens: 200,
    settings: () => ({ effort: 'medium', maxOutputTokens: 300 }),
  })(models);
  await client.transport(query);
  await client.transport({ ...query, maxOutputTokens: 100 });
  expect(run.mock.calls.map(call => call[1].max_output_tokens)).toEqual([200, 100]);
});
