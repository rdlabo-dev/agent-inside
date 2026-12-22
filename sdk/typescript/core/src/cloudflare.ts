import type { LanguageModelV4 } from '@ai-sdk/provider';
import { decisionResult, choiceInput } from './decisions.js';
import type { DecisionProvider, Binding } from './types.js';

const jev = 'typesafe/jev-1.14.0';

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

async function run<M extends string>(
  ai: Binding<M>,
  gatewayId: string,
  model: M,
  input: Record<string, unknown>,
  signal?: AbortSignal | null,
) {
  signal?.throwIfAborted();
  const raw = await ai.run(model, input, { gateway: { id: gatewayId, skipCache: true, collectLog: false } });
  signal?.throwIfAborted();
  let body = raw;
  if (record(raw) && typeof raw.json === 'function') {
    if (!raw.ok) throw new Error('Workers AI request failed');
    body = await raw.json();
  }
  if (!record(body) || body.success === false) throw new Error('Invalid Workers AI response');
  return 'result' in body ? body.result : body;
}

/** Review proposals through a Workers AI binding and gateway. */
export function workersJev(ai: Binding<typeof jev>, gatewayId: string): DecisionProvider {
  return async (input, signal) => {
    const result = await run(ai, gatewayId, jev, choiceInput(input), signal);
    if (!record(result)) throw new Error('Invalid decision');
    const report = record(result.usage) ? result.usage : {};
    return decisionResult(result.truncated ? undefined : result.answers, report.input_tokens, report.output_tokens);
  };
}

// Reuse the official Responses serializer and parser only when generation is requested.
/** Generate replies with an OpenAI model and review them with Jev through the same Workers AI gateway. */
export function workersProvider(
  ai: Binding<typeof jev> & Binding<`openai/${string}`>,
  gatewayId: string,
  model: string,
): Pick<LanguageModelV4, 'doGenerate'> & { reviewer: DecisionProvider } {
  async function load() {
    const { createOpenAI } = await import('@ai-sdk/openai');
    const client = createOpenAI({
      apiKey: 'binding',
      async fetch(_url, init) {
        const { model: _, ...body } = JSON.parse(String(init?.body));
        return Response.json(await run(ai, gatewayId, `openai/${model}`, { ...body, store: false }, init?.signal));
      },
    });
    return client.responses(model);
  }
  let connection: ReturnType<typeof load> | undefined;
  return {
    reviewer: workersJev(ai, gatewayId),
    async doGenerate(options) {
      connection ??= load().catch(error => {
        connection = undefined;
        throw error;
      });
      return (await connection).doGenerate(options);
    },
  };
}
