import { createBooking } from './tables.js';
import { AgentError, createAgent } from '@agent-inside/core';
import { demoSession, demos } from './demos.js';

export async function connect(kind, key) {
  const apiKey = key.trim();
  if (!apiKey) throw Error('Missing key');
  const model = 'openai/gpt-6-luna';
  if (kind === 'OpenRouter') return (await import('@openrouter/ai-sdk-provider')).createOpenRouter({ apiKey })(model);
  if (kind === 'Vercel') return (await import('ai')).createGateway({ apiKey })(model);
  throw Error('Unknown provider');
}

export const limits = { timeoutMs: 60000, maxOutputTokens: 800 };

function scripted(turn, demo, review, proposal) {
  let part;
  if (review) {
    const wrong = turn.wrongSku && proposal.args?.sku === turn.wrongSku;
    part = { type: 'text', text: wrong ? 'arguments' : 'accept' };
  } else if (turn.response || turn.trace.result !== undefined) {
    part = { type: 'text', text: turn.response ?? demo.answer(turn.args, turn.trace.result) };
  } else {
    const args = turn.wrongSku && !turn.attempt++ ? { sku: turn.wrongSku } : turn.args;
    part = {
      type: 'tool-call',
      toolCallId: crypto.randomUUID(),
      toolName: turn.name,
      input: JSON.stringify(args),
    };
  }
  return {
    content: [part],
    usage: { inputTokens: { total: review ? 1 : 5 }, outputTokens: { total: review ? 0 : 2 } },
  };
}

export function createSession(id, provider) {
  const demo = demos[id];
  let turn;
  const model = {
    async doGenerate(options) {
      const { trace, question } = turn;
      const last = options.prompt.at(-1);
      const review = !options.tools;
      const input = review ? JSON.parse(last.content[0].text) : {};
      const proposal = input.proposal;
      if (!review) trace.model = options.tools;
      if (turn.needsStock) {
        const found = review
          ? input.history.some(row => row.assistant === turn.stockAnswer)
          : options.prompt.some(row => row.role === 'assistant' && row.content.some(p => p.text === turn.stockAnswer));
        if (!found) throw Error('Missing history');
      }
      if (last.role === 'tool') {
        trace.result = last.content[0].output.value;
        trace.events.push({ type: 'tool.completed', name: turn.name });
      }
      const result = provider
        ? await provider.doGenerate({ ...options, maxOutputTokens: limits.maxOutputTokens })
        : scripted(turn, demo, review, proposal);
      if (review)
        trace.reviews.push({
          state: { question, proposal: proposal.name ? { calls: [proposal] } : proposal },
          decision: result.content.find(p => p.type === 'text')?.text.trim(),
        });
      const call = result.content.find(part => part.type === 'tool-call');
      if (call)
        try {
          trace.args = JSON.parse(call.input);
        } catch {
          /* SDK rejects malformed calls */
        }
      return result;
    },
  };
  const booking = id === 'restaurant' && !provider ? createBooking() : undefined;
  const rows = new Map();
  let tail = Promise.resolve();
  const storage = {
    withLock(_, work) {
      const job = tail.then(work);
      tail = job.catch(() => {});
      return job;
    },
    load: key => rows.get(key),
    save: (key, value) => rows.set(key, value),
  };
  function record(entry) {
    if (entry.event === 'turn') turn.log = entry;
  }
  const agent = createAgent({
    logger: { debug: record, info: record, warn: record, error: record },
    model,
    tools: booking ? { ...demo.tools, updateBooking: booking.updateBooking } : demo.tools,
    ...(booking || id === 'walkthrough' ? { version: '1' } : {}),
  });
  let threadId;
  const access = { context: demo.context, storage };
  return demoSession(demo, provider, async (question, call) => {
    const trace = { model: [], reviews: [], events: [] };
    turn = { trace, question, ...call, attempt: 0 };
    const start = performance.now();
    if (call.reprice) booking.changePrice();
    let result;
    try {
      result = call.actionId
        ? await agent.run({ actionId: call.actionId, action: call.approved ? 'approve' : 'reject', ...access })
        : await agent.run(question, {
            threadId,
            ...access,
            tokenBudget: call.exhausted ? 0 : 12000,
            signal: AbortSignal.timeout(limits.timeoutMs),
            onProgress: stage => trace.events.push({ type: stage + '.started' }),
          });
    } catch (error) {
      if (!(error instanceof AgentError) || error.reason !== 'limit') throw error;
    }
    threadId = result?.threadId ?? threadId;
    if (result?.status === 'pending') {
      const { summary, changes } = result;
      trace.result = { summary, changes };
      trace.events.push({ type: 'approval.required', name: call.name });
    }
    const { totalTokens, finishReason, actionStatus } = turn.log;
    trace.events.push({ type: 'run.completed', totalTokens, durationMs: performance.now() - start });
    return {
      ...trace,
      actionId: result?.actionId,
      actionStatus,
      booking: call.name === 'updateBooking' ? booking.snapshot() : undefined,
      answer: result?.output ?? 'No action taken.',
      finishReason,
      usage: { totalTokens },
    };
  });
}

export function run(id, question) {
  return createSession(id).ask(question);
}
