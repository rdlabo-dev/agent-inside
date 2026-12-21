import { expect, it, vi } from 'vitest';
import { createAgent, tool } from '../index.js';
import type { StructuredTransport, DecisionProvider } from '../types/provider.js';

const models = { routine: 'one', reasoning: 'one', advanced: 'one' };
const decide: DecisionProvider = async () => ({
  tokens: 1,
  answers: { difficulty: { type: 'choice', choice: 'routine', confidence: 1 } },
});

it('isolates callback-free declarations and review messages across inference attempts', async () => {
  const execute = vi.fn(() => 'unused');
  const offered: object[] = [];
  const prompts: string[] = [];
  const transport: StructuredTransport = async ({ tools, input }) => {
    const read = tools.find(tool => tool.name === 'findTables')!;
    offered.push(read);
    prompts.push(JSON.stringify(input));
    Object.assign(read.parameters, { changed: true });
    Object.assign(input[0] as object, { content: 'changed by provider' });
    if (offered.length === 1) return { status: 'unavailable', reason: 'transient', tokens: 1 };
    return { status: 'calls', tokens: 1, calls: [{ name: 'answer_question', args: { message: 'OK' } }] };
  };
  const agent = createAgent({
    model: { models, decide, transport },
    tools: { findTables: tool({ description: 'Find tables', execute }) },
  });
  const result = await agent.run('Hello');
  expect(result.text).toBe('OK');
  expect(offered).toHaveLength(2);
  expect(Reflect.ownKeys(offered[0]!).sort()).toEqual(['description', 'name', 'parameters', 'strict']);
  expect(offered[1]).not.toBe(offered[0]);
  expect(prompts[1]).toEqual(prompts[0]);
  expect(execute).not.toHaveBeenCalled();
});

it('keeps simultaneous grants, history, token totals and private context separate', async () => {
  type Host = { canSearch: boolean; secret: string };
  const calls: { prompt: string; names: string[] }[] = [];
  const transport: StructuredTransport = async ({ input, tools }) => {
    const prompt = JSON.stringify(input);
    calls.push({ prompt, names: tools.map(tool => tool.name) });
    const member = prompt.includes('member question');
    return {
      status: 'calls',
      tokens: member ? 3 : 1,
      ...(member ? {} : { usageStatus: 'unknown' as const }),
      calls: [{ name: 'answer_question', args: { message: 'Done' } }],
    };
  };
  const findTables = tool({
    description: 'Find tables',
    enabled: (context: Host) => context.canSearch,
    execute: () => 'unused',
  });
  const agent = createAgent({ model: { models, decide, transport }, tools: { findTables } });
  const [member, guest] = await Promise.all([
    agent.run('member question', { context: { canSearch: true, secret: 'hidden' }, prior: [['old', 'member only']] }),
    agent.run('guest question', { context: { canSearch: false, secret: 'hidden' } }),
  ]);
  expect(member.usage.totalTokens).toBe(4);
  expect(guest.usage.totalTokens).toBeNull();
  expect(calls).toHaveLength(2);
  for (const { prompt, names } of calls) {
    const member = prompt.includes('member question');
    expect(names.includes('findTables')).toBe(member);
    expect(prompt.includes('member only')).toBe(member);
    expect(prompt).not.toContain('hidden');
  }
});
