import { createAgent } from '@agent-inside/core';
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
  if (provider?.reviewer) {
    model.reviewer = async (request, signal) => {
      const result = await provider.reviewer(request, signal);
      const { question, proposal } = JSON.parse(request.messages.at(-1).content[0].text);
      turn.trace.reviews.push({
        state: { question, proposal: proposal.name ? { calls: [proposal] } : proposal },
        decision: result.choice,
      });
      return result;
    };
  }
  // The walkthrough only permits declining the displayed reservation.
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
  const agent = createAgent({
    model,
    tools: demo.tools,
    ...(id === 'walkthrough' ? { storage, version: '1' } : {}),
  });
  const thread = agent.thread();
  let actionId;
  return demoSession(demo, provider, async (question, call) => {
    const trace = { model: [], reviews: [], events: [] };
    turn = { trace, question, ...call, attempt: 0 };
    const start = performance.now();
    const result = call.decline
      ? await thread.resume({ actionId, approved: false })
      : await thread.run(question, {
          context: demo.context,
          tokenBudget: call.exhausted ? 0 : 12000,
          signal: AbortSignal.timeout(limits.timeoutMs),
          onProgress: stage => trace.events.push({ type: stage + '.started' }),
        });
    if (result.interrupt) {
      actionId = result.actionId;
      const { summary, changes } = result.interrupt;
      trace.result = { summary, changes };
      trace.events.push({ type: 'approval.required', name: call.name });
    }
    const totalTokens = result.totalTokens;
    trace.events.push({ type: 'run.completed', totalTokens, durationMs: performance.now() - start });
    return {
      ...trace,
      answer: result.text ?? 'No action taken.',
      finishReason: result.finishReason,
      usage: { totalTokens },
    };
  });
}

export function run(id, question) {
  return createSession(id).ask(question);
}
