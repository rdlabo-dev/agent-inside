import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { Binding } from './types.js';

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

async function workersResponse(body: unknown) {
  if (record(body) && typeof body.json === 'function') {
    if (!body.ok) throw new Error('Workers AI request failed');
    body = await body.json();
  }
  if (!record(body) || body.success === false) throw new Error('Invalid Workers AI response');
  return Response.json('result' in body ? body.result : body);
}

// Reuse the official Responses serializer and parser only when generation is requested.
/** Generate replies with an OpenAI model through a Workers AI gateway. */
export function workersProvider(
  ai: Binding<`openai/${string}`>,
  gatewayId: string,
  model: string,
): Pick<LanguageModelV4, 'doGenerate'> {
  async function load() {
    const { createOpenAI } = await import('@ai-sdk/openai');
    const client = createOpenAI({
      apiKey: 'binding',
      async fetch(_url, init) {
        const { model: _, ...body } = JSON.parse(String(init?.body));
        const signal = init?.signal;
        signal?.throwIfAborted();
        const raw = await ai.run(
          `openai/${model}`,
          { ...body, store: false },
          { gateway: { id: gatewayId, skipCache: true, collectLog: false } },
        );
        signal?.throwIfAborted();
        return workersResponse(raw);
      },
    });
    return client.responses(model);
  }
  let connection: ReturnType<typeof load> | undefined;
  return {
    async doGenerate(options) {
      connection ??= load().catch(error => {
        connection = undefined;
        throw error;
      });
      return (await connection).doGenerate(options);
    },
  };
}
