import { lookup as readMarker, evidenceInstructions } from '../tools/reads.js';
import { prepareConversation } from '../context/conversation.js';
import { decisions } from '../loop/decisions.js';
import type { InvocationLimits } from '../usage/invocation.js';
import { Observation } from '../conversation/observation.js';
import { expect, it, vi } from 'vitest';
import { createAgent, tool, ToolKind } from '../index.js';
import prompts from '../loop/prompts.js';
import { prepareStructured, runStructuredTurn, type ConnectedPlan } from './structured.js';
import { ReplyTool, replyTools } from '../tools/replies.js';
import { defineTerminalTool } from '../tools/terminal.js';
import type { DecisionProvider, StructuredTransport } from '../types/provider.js';

import { z } from 'zod';

function reply(name: ReplyTool, tools = replyTools()) {
  return tools.find(tool => tool.name === name)!;
}

function asRead<T extends object>(tool: T) {
  return { ...tool, [readMarker]: true as const };
}
const models = { routine: 'small', reasoning: 'medium', advanced: 'large' };
function choice(choice: string) {
  return { type: 'choice', choice, confidence: 1 };
}
const decide: DecisionProvider = async ({ questions }) => ({
  tokens: 1,
  answers: questions.difficulty ? { difficulty: choice('routine') } : { review: choice('accept') },
});
const fallback = defineTerminalTool('clarify', 'Ask', z.object({}), () => ({ message: 'clarify' }));
const common = {
  tools: [fallback],
  instructions: 'base',
};
function runPlan(
  config: Omit<ConnectedPlan, 'dialogue' | 'facts'> &
    Partial<Pick<ConnectedPlan, 'dialogue'>> & { invocationLimits?: InvocationLimits },
  question: string,
  signal = new AbortController().signal,
) {
  const observation = new Observation();
  const { invocationLimits: limits, connection } = config;
  return runStructuredTurn(
    { facts: [], dialogue: [{ role: 'user', content: question }], ...config },
    {
      question,
      history: prepareConversation(undefined),
      thread: { observation, signal, limits },
      driver: decisions(question, { decide: connection.decide, invocation: limits }, observation, signal),
    },
  );
}
function call(name: string, args: unknown = {}) {
  return {
    status: 'calls' as const,
    tokens: 2,
    calls: [{ name, args }],
  };
}

it('uses only the active reads for classification, generation and evidence guidance', async () => {
  const mockDecision = vi.fn(decide);
  const transport = vi.fn<StructuredTransport>(async () => call('answer_question', { message: 'Hello' }));
  const model = { decide: mockDecision, transport, models };
  const stock = tool({ kind: ToolKind.Read, description: 'Private inventory', enabled: false, execute: () => 1 });
  await createAgent({ model, tools: { stock } }).run('Hello');
  expect(mockDecision.mock.calls[0]![0].questions.read).toBeUndefined();
  const query = transport.mock.calls[0]![0];
  expect(query.tools.map(tool => tool.name)).not.toContain('stock');
  expect(query.input).not.toContainEqual(
    expect.objectContaining({ content: expect.stringContaining(evidenceInstructions) }),
  );
});

it('binds the provider once while reviewing each proposed action without granting approval', async () => {
  const mockDecision = vi.fn(decide);
  const transport = vi.fn<StructuredTransport>(async () => call('reserve'));
  const connect = vi.fn(() => ({ decide: mockDecision, transport }));
  const execute = vi.fn(() => 'written');
  const reserve = tool({
    kind: ToolKind.Action,
    description: 'Reserve',
    inputSchema: z.strictObject({}),
    preview: () => ({ revision: '1', summary: 'Reserve', changes: {} }),
    execute,
  });
  const agent = createAgent({ model: { ...connect(), models }, tools: { reserve } });
  for (const message of ['Reserve one', 'Reserve another']) {
    const result = await agent.run(message);
    expect(result.text).toContain('Confirmation required');
  }
  expect(connect).toHaveBeenCalledOnce();
  expect(mockDecision.mock.calls.filter(([request]) => request.questions.review)).toHaveLength(2);
  expect(execute).not.toHaveBeenCalled();
});

it('uses the default tools for an unknown classification and adds retry instructions once', async () => {
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('lookup'))
    .mockResolvedValueOnce(call('clarify'));
  const result = await runPlan(
    {
      ...common,
      connection: prepareStructured({
        models,
        provider: { transport, decide: async () => ({ tokens: 1, answers: { review: choice('accept') } }) },
      }),
    },
    'stock?',
  );
  expect(result.reply).toEqual({ message: 'clarify' });
  expect(transport.mock.calls[1][0]).toMatchObject({
    model: 'large',
    input: [{ content: 'base ' + prompts.retryStep }, { content: 'stock?' }],
    tools: [{ name: 'clarify' }],
  });
});
it.each(['abort', 'throw'])('preserves usage on %s', async mode => {
  const controller = new AbortController();
  const config = {
    ...common,
    connection: prepareStructured({
      models,
      provider: {
        decide,
        async transport() {
          if (mode === 'throw') throw new Error('offline');
          controller.abort();
          return call('clarify');
        },
      },
    }),
  };
  const reply = runPlan(config, 'stock?', controller.signal);
  if (mode === 'throw') await expect(reply).rejects.toMatchObject({ cause: new Error('offline') });
  else expect((await reply).errorCode).toBe('cancelled');
});

it('classifies with the six preceding projected messages and the current question once', async () => {
  const dialogue = Array.from({ length: 9 }, (_, i) => ({
    role: i % 2 ? ('assistant' as const) : ('user' as const),
    content: String(i),
  }));
  const mockDecision = vi.fn(decide);
  const config = {
    ...common,
    dialogue,
    connection: prepareStructured({
      models,
      provider: { decide: mockDecision, transport: async () => call('clarify') },
    }),
  };
  await runPlan(config, '8');
  expect(mockDecision.mock.calls[0]?.[0].state).toEqual({
    question: '8',
    hasPriorContext: true,
    dialogue: dialogue.slice(2, 8),
  });
});

it('derives read choices and replans a rejected lookup on a stronger model without exposing other actions', async () => {
  const first = vi.fn(() => 'wrong');
  const second = vi.fn(() => 'right');
  const reads = [
    defineTerminalTool('stock', 'Inventory', z.object({}), first),
    defineTerminalTool('sales', 'Revenue', z.object({}), second),
  ];
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('stock'))
    .mockResolvedValueOnce(call('sales'))
    .mockResolvedValueOnce(call('answer_question', { message: 'right' }));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine'), read: choice('stock') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('retry') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('accept') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('accept') } });
  const config = {
    ...common,
    tools: [fallback, reply(ReplyTool.Answer), ...reads.map(asRead)],
    connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
  };
  const result = await runPlan(config, 'sales?');
  expect(result.reply).toEqual({ message: 'right' });
  expect(result.usage.totalTokens).toBe(9);
  expect(mockDecision.mock.calls[0]?.[0].questions.read?.criteria).toEqual({
    stock: 'Inventory',
    sales: 'Revenue',
    other: expect.any(String),
  });
  expect(transport.mock.calls[0]?.[0]).toMatchObject({
    required: 'stock',
    model: 'small',
    tools: [{ name: 'stock' }],
  });
  expect(transport.mock.calls[1]?.[0]).toMatchObject({
    required: undefined,
    model: 'medium',
    tools: [{ name: 'stock' }, { name: 'sales' }],
  });
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
});

it('keeps the default plan on an uncertain direct read and rejects reserved names', async () => {
  const transport = vi.fn<StructuredTransport>(async () => call('clarify'));
  const mockDecision: DecisionProvider = async input =>
    input.questions.difficulty
      ? {
          tokens: 1,
          answers: { difficulty: choice('routine'), read: { ...choice('lookup'), confidence: 0.79 } },
        }
      : decide(input);
  const lookup = defineTerminalTool('lookup', 'Lookup', z.object({}), () => 'read');
  const config = {
    ...common,
    connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
    tools: [...common.tools, asRead(lookup)],
  };
  expect((await runPlan(config, 'stock?')).reply).toEqual({ message: 'clarify' });
  expect(transport.mock.calls[0]?.[0].tools.map(t => t.name)).toEqual(['clarify', 'lookup']);
  await expect(
    runPlan(
      {
        ...common,
        connection: prepareStructured({ models, provider: { decide, transport } }),
        tools: [...common.tools, ...[lookup, lookup].map(asRead)],
      },
      'stock?',
    ),
  ).rejects.toThrow('unique');
});

it('can ask after a narrowed read without restoring unrelated tools', async () => {
  const read = vi.fn(() => 'stock');
  const stock = defineTerminalTool('stock', 'Stock', z.object({}), read);
  const ask = reply(ReplyTool.Ask);
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('stock'))
    .mockResolvedValueOnce(call('ask_user', { message: 'Which day?' }));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine'), read: choice('stock') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('clarify') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('retry') } });
  const config = {
    ...common,
    invocationLimits: { maxSteps: 2 },
    tools: [fallback, ask, asRead(stock)],
    connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
  };
  expect((await runPlan(config, 'stock?')).reply).toMatchObject({ message: 'Which day?' });
  expect(read).not.toHaveBeenCalled();
  expect(transport.mock.calls.map(([q]) => q.tools.map(t => t.name))).toEqual([['stock'], ['ask_user']]);
  expect(mockDecision).toHaveBeenCalledTimes(2);
});

it.each([undefined, 2])('preserves a final review outage with maxSteps=%s', async maxSteps => {
  const execute = vi.fn(() => 'stock');
  const read = defineTerminalTool('inventory', 'Stock', z.object({ day: z.number() }), execute);
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('inventory', { day: 1 }))
    .mockResolvedValueOnce(call('inventory', { day: 2 }));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({
      tokens: 1,
      answers: { difficulty: choice('routine'), read: choice('inventory') },
    })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('arguments') } })
    .mockResolvedValueOnce({ tokens: 1, answers: {} });
  const config = {
    ...common,
    invocationLimits: { maxSteps },
    connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
    tools: [...common.tools, asRead(read)],
  };
  expect((await runPlan(config, 'Stock on day 2?')).errorCode).toBe('unavailable');
  expect(transport).toHaveBeenCalledTimes(2);
  expect(execute).not.toHaveBeenCalled();
});

it('never executes rejected parameters repeated with reordered keys', async () => {
  const read = vi.fn(() => 'stock');
  const stock = defineTerminalTool('stock', 'Stock', z.object({ day: z.number(), sku: z.string() }), read);
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('stock', { day: 1, sku: 'a' }))
    .mockResolvedValueOnce(call('stock', { sku: 'a', day: 1 }));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('arguments') } });
  const config = {
    ...common,
    tools: [stock],
    connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
  };
  expect((await runPlan(config, 'stock on day 2?')).errorCode).toBe('exhausted');
  expect(read).not.toHaveBeenCalled();
  expect(mockDecision).toHaveBeenCalledTimes(2);
  expect(transport.mock.calls[1]![0].input.at(-1)).toEqual({
    role: 'user',
    content: JSON.stringify({ rejectedArguments: { day: 1, sku: 'a' } }),
  });
});

it.each(['clarify', 'blocked'] as const)('narrows a %s repair to a trusted reply at the same tier', async reason => {
  const read = vi.fn(() => 'stock');
  const stock = defineTerminalTool('stock', 'Stock', z.object({}), read);
  const replies = replyTools();
  const target = reply(reason === 'clarify' ? ReplyTool.Ask : ReplyTool.Blocker, replies);
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('stock'))
    .mockResolvedValueOnce(call(target.name, { message: 'Check the date' }));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine'), read: choice('stock') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice(reason) } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('accept') } });
  const config = {
    ...common,
    tools: [...replies, fallback, asRead(stock)],
    connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
  };
  expect((await runPlan(config, 'stock?')).reply).toMatchObject({
    message: 'Check the date',
  });
  expect(read).not.toHaveBeenCalled();
  expect(transport.mock.calls[1]![0]).toMatchObject({
    model: 'small',
    required: target.name,
    tools: [{ name: target.name }],
  });
});

it('does not authorize a custom operation named ask_user during a restricted lookup', async () => {
  const execute = vi.fn(() => 'unexpected');
  const stock = defineTerminalTool('stock', 'Stock', z.object({}), execute);
  const custom = defineTerminalTool('ask_user', 'Side effect', z.object({}), execute);
  const transport = vi.fn<StructuredTransport>().mockResolvedValueOnce(call('stock'));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine'), read: choice('stock') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('clarify') } });
  const result = await runPlan(
    {
      ...common,
      tools: [custom, asRead(stock)],
      connection: prepareStructured({ models, provider: { decide: mockDecision, transport } }),
    },
    'stock?',
  );
  expect(result.errorCode).toBe('exhausted');
  expect(transport).toHaveBeenCalledOnce();
  expect(execute).not.toHaveBeenCalled();
});

it('restricts a lookup repair to reads in the current selection', async () => {
  const stock = defineTerminalTool('stock', 'Stock', z.object({}), () => 'verified');
  const action = defineTerminalTool('write', 'Save', z.object({}), () => 'saved');
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('write'))
    .mockResolvedValueOnce(call('stock'))
    .mockResolvedValueOnce(call('answer_question', { message: 'verified' }));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine'), read: choice('other') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('lookup') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('accept') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('accept') } });
  const result = await runPlan(
    {
      ...common,
      tools: [asRead(stock), action, reply(ReplyTool.Answer)],
      connection: prepareStructured({ models, provider: { decide: mockDecision, transport } }),
    },
    'stock?',
  );
  expect(result.reply).toEqual({ message: 'verified' });
  expect(transport.mock.calls[1]![0]).toMatchObject({ model: 'small', tools: [{ name: 'stock' }] });
});

it('keeps clarification available after a rejected direct read is replanned', async () => {
  const execute = vi.fn(() => 'unexpected');
  const reads = ['stock', 'sales'].map(name => defineTerminalTool(name, name, z.object({}), execute));
  const ask = reply(ReplyTool.Ask);
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('stock'))
    .mockResolvedValueOnce(call('sales'))
    .mockResolvedValueOnce(call('ask_user', { message: 'Which day?' }));
  const mockDecision = vi
    .fn<DecisionProvider>()
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine'), read: choice('stock') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('lookup') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('clarify') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('accept') } });
  const result = await runPlan(
    {
      ...common,
      tools: [ask, ...reads.map(asRead)],
      invocationLimits: { maxSteps: 4 },
      connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
    },
    'sales?',
  );
  expect(result.reply).toMatchObject({ message: 'Which day?' });
  expect(transport.mock.calls[2]![0].tools.map(t => t.name)).toEqual(['ask_user']);
  expect(execute).not.toHaveBeenCalled();
});

it.each(Object.values(ReplyTool))('returns %s without spending the last token on another review', async name => {
  const tool = reply(name);
  const result = await runPlan(
    {
      ...common,
      tools: [tool],
      invocationLimits: { tokenBudget: 4 },
      connection: prepareStructured({
        models,
        provider: { decide, transport: async () => call(tool.name, { message: 'approved' }) },
      }),
    },
    'stock?',
  );
  expect(result.reply).toMatchObject({ message: 'approved' });
  expect(result.usage.totalTokens).toBe(3);
  expect(result.errorCode).toBeUndefined();
});

it('never treats an operation with a reply name as budget-free', async () => {
  const execute = vi.fn(() => 'unexpected');
  const tool = defineTerminalTool('answer_question', 'Write', z.object({}), execute);
  const result = await runPlan(
    {
      ...common,
      tools: [tool],
      invocationLimits: { tokenBudget: 4 },
      connection: prepareStructured({ models, provider: { decide, transport: async () => call(tool.name) } }),
    },
    'stock?',
  );
  expect(result.errorCode).toBe('budget_exceeded');
  expect(execute).not.toHaveBeenCalled();
});

it.each([
  ['clarify', 'ask_user'],
  ['blocked', 'explain_blocker'],
])('never redirects %s to a same-name operation in the active selection', async (reason, name) => {
  const execute = vi.fn(() => 'ran');
  const stock = defineTerminalTool('stock', 'Stock', z.object({}), execute);
  const collision = defineTerminalTool(name, 'Custom operation', z.object({}), execute);
  const transport = vi.fn<StructuredTransport>(async () => call('stock'));
  const mockDecision = vi
    .fn(decide)
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice(reason) } });
  const result = await runPlan(
    {
      ...common,
      tools: [stock, collision],
      connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
    },
    'stock?',
  );
  expect(result.errorCode).toBe('exhausted');
  expect(transport).toHaveBeenCalledOnce();
  expect(execute).not.toHaveBeenCalled();
});

it('compares rejected calls after trimming, defaults and stripping unknown fields', async () => {
  const execute = vi.fn(() => 'ran');
  const stock = defineTerminalTool(
    'stock',
    'Stock',
    z.object({ sku: z.string().trim(), day: z.number().default(1) }),
    execute,
  );
  const transport = vi
    .fn<StructuredTransport>()
    .mockResolvedValueOnce(call('stock', { sku: 'white ', ignored: true }))
    .mockResolvedValueOnce(call('stock', { sku: ' white', day: 1 }));
  const mockDecision = vi
    .fn(decide)
    .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine') } })
    .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('arguments') } });
  const result = await runPlan(
    {
      ...common,
      invocationLimits: { maxSteps: 2 },
      tools: [stock],
      connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
    },
    'red stock?',
  );
  expect(result.errorCode).toBe('exhausted');
  expect(mockDecision.mock.calls[1]![0].state.proposal).toEqual({
    calls: [{ name: 'stock', args: { sku: 'white', day: 1 } }],
  });
  expect(mockDecision).toHaveBeenCalledTimes(2);
  expect(execute).not.toHaveBeenCalled();
});

it('rebuilds only pending context after overflow and reviews the exact retry input', async () => {
  const older = 'pending'.repeat(800);
  const memory = { checkpoint: { through: 'a', summary: 'verified' }, pending: [{ id: 'b', text: older }] };
  const prompts: string[] = [];
  const transport: StructuredTransport = async ({ input }) => {
    prompts.push(JSON.stringify(input));
    if (prompts.length === 1) return { status: 'unavailable', tokens: 3, reason: 'context_length_exceeded' };
    return call('clarify');
  };
  const mockDecision = vi.fn(decide);
  const result = await runPlan(
    {
      ...common,
      connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
      memory,
    },
    'current',
  );
  expect(result.reply).toEqual({ message: 'clarify' });
  expect(prompts[0]).toContain(older);
  expect(prompts[1]).not.toContain(older);
  expect(prompts[1]).toContain('verified');
  expect(prompts[1]).toContain('missingHistory');
  expect(prompts[1]).toContain('current');
  const retry = JSON.parse(prompts[1]!);
  const state = mockDecision.mock.calls.at(-1)![0].state;
  expect(retry.pop()).toEqual({ role: 'user', content: state.question });
  expect(state.messages).toEqual(retry);
  expect(memory.pending[0]?.text).toBe(older);
  expect(result.usage.totalTokens).toBe(7);
});
it('counts a charged transient failure without exceeding the limit', async () => {
  const transport = vi.fn<StructuredTransport>(async () => ({
    status: 'unavailable',
    reason: 'transient',
    tokens: 3,
    retryAfterMs: 0,
  }));
  const result = await runPlan(
    {
      ...common,
      connection: prepareStructured({ models, provider: { decide, transport } }),
      invocationLimits: { tokenBudget: 4 },
    },
    'current',
  );
  expect(result.errorCode).toBe('budget_exceeded');
  expect(result.usage.totalTokens).toBe(4);
  expect(transport).toHaveBeenCalledOnce();
});

it('refits pending turns when a repair selects a smaller model window', async () => {
  const memory = { pending: [{ text: 'old'.repeat(3000) }, { text: 'newer fact' }] };
  const requests: { model: string; input: unknown[] }[] = [];
  const transport: StructuredTransport = async ({ model, input }) => {
    requests.push({ model, input });
    return requests.length === 1 ? call('unknown') : call('clarify');
  };
  const result = await runPlan(
    {
      ...common,
      connection: prepareStructured({
        models,
        modelInputBytes: { small: 16000, medium: 2000 },
        provider: { decide, transport },
      }),
      memory,
    },
    'current',
  );
  expect(result.reply).toEqual({ message: 'clarify' });
  expect(requests.map(x => x.model)).toEqual(['small', 'medium']);
  expect(JSON.stringify(requests[0])).toContain('old'.repeat(3000));
  expect(JSON.stringify(requests[1])).toContain('newer fact');
  expect(JSON.stringify(requests[1])).toContain('missingHistory');
  expect(JSON.stringify(requests[1])).toContain('current');
  expect(JSON.stringify(requests[1])).not.toContain('old'.repeat(3000));
});
it('never removes mandatory input to force a fit', async () => {
  const transport = vi.fn<StructuredTransport>();
  const result = await runPlan(
    {
      ...common,
      connection: prepareStructured({ models, modelInputBytes: { small: 128 }, provider: { decide, transport } }),
    },
    '€'.repeat(90),
  );
  expect(transport).not.toHaveBeenCalled();
  expect(result.errorCode).toBe('unavailable');
});

it.each([undefined, 2])(
  'respects the question budget after repeated rejected read arguments with maxSteps %s',
  async maxSteps => {
    const execute = vi.fn(() => 'unexpected');
    const read = defineTerminalTool('stock', 'Stock', z.object({}), execute);
    const transport = vi
      .fn<StructuredTransport>()
      .mockResolvedValueOnce(call('stock'))
      .mockResolvedValueOnce(call('stock'))
      .mockResolvedValueOnce(call('ask_user', { message: 'Which day?' }));
    const mockDecision = vi
      .fn<DecisionProvider>()
      .mockResolvedValueOnce({ tokens: 1, answers: { difficulty: choice('routine'), read: choice('stock') } })
      .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('arguments') } })
      .mockResolvedValueOnce({ tokens: 1, answers: { review: choice('accept') } });
    const result = await runPlan(
      {
        ...common,
        tools: [reply(ReplyTool.Ask), asRead(read)],
        invocationLimits: { maxSteps },
        connection: prepareStructured({ models, provider: { transport, decide: mockDecision } }),
      },
      'stock?',
    );
    expect(execute).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledTimes(maxSteps ?? 3);
    if (maxSteps) expect(result.errorCode).toBe('exhausted');
    else expect(result.reply).toMatchObject({ message: 'Which day?' });
  },
);
