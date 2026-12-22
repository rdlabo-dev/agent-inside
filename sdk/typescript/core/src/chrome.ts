import type { LanguageModelV4, LanguageModelV4Prompt } from '@ai-sdk/provider';
import type { DecisionProvider, PromptAPI } from './types.js';

function transcript(messages: LanguageModelV4Prompt) {
  for (const message of messages)
    if (message.role !== 'system' && message.content.some(part => part.type === 'file'))
      throw Error('Chrome model requires text input');
  const only = messages.length === 1 && messages[0];
  if (only && only.role === 'user' && only.content.length === 1 && only.content[0].type === 'text')
    return only.content[0].text;
  return JSON.stringify(messages);
}

function object(properties: Record<string, unknown>) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

/**
 * Connect to Chrome's on-device Prompt API for text and tool proposals.
 * Call from a user gesture after explaining that Chrome may download the model.
 * Each generation and review uses an isolated session. No cloud fallback.
 */
export async function chromeAI(
  signal?: AbortSignal,
): Promise<Pick<LanguageModelV4, 'doGenerate'> & { reviewer: DecisionProvider }> {
  const { LanguageModel: api } = globalThis as typeof globalThis & { LanguageModel?: PromptAPI };
  const text = [{ type: 'text', languages: ['en', 'ja'] }];
  const options = { expectedInputs: text, expectedOutputs: text };
  signal?.throwIfAborted();
  const status = await api?.availability(options);
  if (!api || !status || status === 'unavailable') throw Error('Chrome built-in AI unavailable');
  if (status !== 'available') {
    (await api.create({ ...options, signal })).destroy();
    signal?.throwIfAborted();
  }

  const infer = async (system: string, input: string, responseConstraint: object, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const session = await api.create({ ...options, initialPrompts: [{ role: 'system', content: system }], signal });
    try {
      const request = { signal, responseConstraint };
      const before = session.contextUsage;
      const measured = await session.measureContextUsage(input, request);
      const raw = await session.prompt(input, request);
      signal?.throwIfAborted();
      const total = session.contextUsage;
      const count = before + measured;
      // A fresh session contains only the instructions, constrained request and response.
      const known = Number.isSafeInteger(total) && Number.isSafeInteger(count) && count >= 0 && total > count;
      return {
        value: JSON.parse(raw),
        tokens: known ? total : undefined,
        usage: {
          inputTokens: {
            total: known ? count : undefined,
            noCache: undefined,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: known ? total - count : undefined, text: undefined, reasoning: undefined },
        },
      };
    } finally {
      session.destroy();
    }
  };

  return {
    async reviewer({ instructions, messages, criteria }, signal) {
      const choices = Object.keys(criteria);
      const { value, tokens } = await infer(
        instructions + '\n' + JSON.stringify(criteria),
        transcript(messages),
        { type: 'string', enum: choices },
        signal,
      );
      return { choice: choices.includes(value) ? value : null, tokens };
    },
    async doGenerate({ prompt, tools = [], responseFormat, abortSignal }) {
      const [system, ...messages] = prompt;
      if (system.role !== 'system') throw Error('Expected agent instructions');
      const schema = responseFormat?.type === 'json' ? responseFormat.schema : { type: 'string' };
      const calls = tools.map(tool => {
        if (tool.type !== 'function') throw Error('Expected a function tool');
        return object({
          name: { type: 'string', enum: [tool.name], description: tool.description },
          arguments: tool.inputSchema,
        });
      });
      const answer = object({ answer: schema });
      const { value, usage } = await infer(
        system.content,
        transcript(messages),
        calls.length ? { anyOf: [answer, ...calls] } : answer,
        abortSignal,
      );
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const keys = Object.keys(value);
        if (
          keys.length === 1 &&
          keys[0] === 'answer' &&
          (responseFormat?.type === 'json' || typeof value.answer === 'string')
        )
          return {
            content: [
              { type: 'text', text: responseFormat?.type === 'json' ? JSON.stringify(value.answer) : value.answer },
            ],
            usage,
            finishReason: { unified: 'stop', raw: undefined },
            warnings: [],
          };
        if (
          keys.length === 2 &&
          typeof value.name === 'string' &&
          Object.hasOwn(value, 'arguments') &&
          tools.some(t => t.name === value.name)
        )
          return {
            content: [
              {
                type: 'tool-call',
                toolName: value.name,
                toolCallId: crypto.randomUUID(),
                input: JSON.stringify(value.arguments),
              },
            ],
            usage,
            finishReason: { unified: 'tool-calls', raw: undefined },
            warnings: [],
          };
      }
      throw Error('Invalid Chrome proposal');
    },
  };
}
