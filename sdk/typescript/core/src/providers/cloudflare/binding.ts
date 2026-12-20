import { modelTiers } from '../models.js';
import { automaticClassification, modelDecisions } from '../../routing/model-decisions.js';
import { gatewayResult } from './usage.js';
import { defaultMaxOutputTokens, requestTimeout } from '../../usage/limits.js';
import type { StructuredFactory } from '../../agent/structured.js';
import type { Tier, DecisionProvider, StructuredTransport } from '../../types/provider.js';

// Structural boundary so the core can compile and run without Workers types.
type ResponsesModel = `openai/${string}`;
type Binding<Model extends string> = {
  /** Run the selected model through the configured gateway. */
  run(
    model: Model,
    input: Record<string, unknown>,
    options: {
      gateway: { id: string; skipCache: boolean; collectLog: boolean; requestTimeoutMs: number };
    },
  ): Promise<unknown>;
};

/** Request overrides and the default generation output limit. */
export interface WorkersProviderOptions {
  /** Defaults to the routine Responses model. */
  decide?: (...args: [...Parameters<DecisionProvider>, requestTimeoutMs?: number]) => ReturnType<DecisionProvider>;
  /** OpenAI model IDs without the gateway prefix. */
  models: string | Readonly<Record<Tier, string>>;
  /** Per-generation timeout in milliseconds, at least 1000. */
  timeoutMs?: number;
  /** Per-model settings cannot exceed an explicit shared output cap. */
  settings?(model: string): { effort: 'low' | 'medium' | 'high'; maxOutputTokens: number };
  maxOutputTokens?: number;
}

interface WorkersRequestOptions extends Omit<WorkersProviderOptions, 'models'> {
  settings: NonNullable<WorkersProviderOptions['settings']>;
}

function responsesRequest(ai: Binding<ResponsesModel>, gatewayId: string, options: WorkersRequestOptions) {
  return async (model: string, body: object, signal?: AbortSignal) => {
    const requestTimeoutMs = requestTimeout(signal, options.timeoutMs ?? 30_000, 1000);
    const { effort, maxOutputTokens } = options.settings(model);
    if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) throw new RangeError('Invalid output limit');
    const requested =
      'max_output_tokens' in body && typeof body.max_output_tokens === 'number' ? body.max_output_tokens : Infinity;
    const cap = Math.min(options.maxOutputTokens ?? Infinity, maxOutputTokens, requested);
    if (!Number.isSafeInteger(cap) || cap < 1) throw new RangeError('Invalid output limit');
    const raw = await ai.run(
      `openai/${model}`,
      { ...body, reasoning: { effort }, max_output_tokens: cap },
      { gateway: { id: gatewayId, requestTimeoutMs, skipCache: true, collectLog: false } },
    );
    return gatewayResult(raw, 'stream' in body && body.stream === true);
  };
}

/** Workers AI binding for Responses requests. */
export type WorkersProviderBinding = Binding<ResponsesModel>;
/** Run a Responses transport through an existing Workers binding. */
export function workersProvider(
  ai: WorkersProviderBinding,
  gatewayId: string,
  options: WorkersProviderOptions,
): StructuredFactory & { models: Record<Tier, string>; supportsMaxOutputTokens: true } {
  const { timeoutMs, maxOutputTokens, decide } = options;
  if (decide !== undefined && typeof decide !== 'function') throw new TypeError('Expected a decision callback');
  if ('deadline' in options || 'deadlineMs' in options) throw new RangeError('Use limits.timeoutMs on each run');
  if (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000))
    throw new RangeError('Invalid request timeout');
  const connect: StructuredFactory = models => {
    const max = maxOutputTokens ?? defaultMaxOutputTokens;
    if (!Number.isSafeInteger(max) || max < 1) throw new RangeError('Invalid output limit');
    const request = responsesRequest(ai, gatewayId, {
      maxOutputTokens,
      timeoutMs,
      settings:
        options.settings ??
        (model =>
          model === models.routine
            ? { effort: 'low', maxOutputTokens: Math.ceil(max / 2) }
            : { effort: 'medium', maxOutputTokens: max }),
    });
    const transport: StructuredTransport = async (query, selected) => {
      const { responsesTransport } = await import('../responses.js');
      return responsesTransport((model, body) => request(model, body, query.signal))(query, selected);
    };
    return {
      [automaticClassification]: decide === undefined,
      decide: decide
        ? (input, signal) => decide(input, signal, requestTimeout(signal, timeoutMs ?? 30_000, 1000))
        : modelDecisions(transport, models.routine),
      transport,
    };
  };
  return Object.assign(connect, {
    supportsMaxOutputTokens: true as const,
    models: modelTiers(options.models),
  });
}
