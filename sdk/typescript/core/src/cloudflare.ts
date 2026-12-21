import type { LanguageModelV4 } from '@ai-sdk/provider';
import { type DecisionProvider, usage, verdict, jevInput } from './decisions.js';

const jev = 'typesafe/jev-1.14.0';
type Binding<Model extends string> = {
  run(
    model: Model,
    input: Record<string, unknown>,
    options: { gateway: { id: string; skipCache: boolean; collectLog: boolean } },
  ): Promise<unknown>;
};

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

export function workersJev(ai: Binding<typeof jev>, gatewayId: string): DecisionProvider {
  return async (input, signal) => {
    const result = await run(ai, gatewayId, jev, jevInput(input), signal);
    if (!record(result)) throw new Error('Invalid decision');
    const report = record(result.usage) ? result.usage : {};
    return {
      choice: result.truncated ? null : verdict(result.answers),
      tokens: usage(report.input_tokens, report.output_tokens),
    };
  };
}

// Reuse the official Responses serializer and parser only when generation is requested.
export function workersProvider(
  ai: Binding<typeof jev> & Binding<`openai/${string}`>,
  gatewayId: string,
  model: string,
): Pick<LanguageModelV4, 'doGenerate'> & { decide: DecisionProvider } {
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
    decide: workersJev(ai, gatewayId),
    async doGenerate(options) {
      connection ??= load();
      return (await connection).doGenerate(options);
    },
  };
}
