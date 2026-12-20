import { openAiModels } from '../models.js';
import { cachedTokens, FailedDecision } from '../failure.js';
import { reportedCost } from '../../usage/cost.js';
import { gatewayResult, record } from './usage.js';
import { defaultMaxOutputTokens, requestTimeout } from '../../usage/limits.js';
import type { StructuredFactory } from '../../agent/structured.js';
import type { Tier, JevDecision } from '../../types/provider.js';

// Structural boundary so the core can compile and run without Workers types.
/** Workers AI gateway operations required for Jev decisions. */
export interface JevBinding {
  /** Run the selected model through the configured gateway. */
  run(
    model: 'typesafe/jev-1.14.0',
    input: Record<string, unknown>,
    options: {
      gateway: { id: string; skipCache: boolean; collectLog: boolean; requestTimeoutMs: number };
    },
  ): Promise<unknown>;
}

/** Jev decision function backed by the Workers AI gateway. */
export function workersJev(ai: JevBinding, gatewayId: string): JevDecision {
  const model = 'typesafe/jev-1.14.0';
  return async ({ state, questions }, signal) => {
    const requestTimeoutMs = requestTimeout(signal, 1800, 1000);
    const result = await ai
      .run(
        model,
        { state, questions },
        {
          gateway: { id: gatewayId, skipCache: true, collectLog: false, requestTimeoutMs },
        },
      )
      .then(raw => gatewayResult(raw))
      .catch(error => new FailedDecision(error, model));
    if (result instanceof FailedDecision) return result;
    const report = record(result) && record(result.usage) ? result.usage : {};
    const cost = reportedCost(report.cost);
    const { input_tokens: inputTokens, output_tokens: outputTokens } = report;
    if (
      !record(result) ||
      typeof inputTokens !== 'number' ||
      typeof outputTokens !== 'number' ||
      ![inputTokens, outputTokens].every(n => Number.isSafeInteger(n) && n >= 0)
    )
      return new FailedDecision({ usage: { ...report, cost } }, model);
    return {
      answers: result.answers,
      model,
      inputTokens,
      outputTokens,
      cachedInputTokens: cachedTokens(report),
      tokens: inputTokens + outputTokens,
      ...(cost !== undefined && { cost }),
    };
  };
}

/** Workers AI operations required to generate responses. */
export interface ResponsesBinding {
  /** Run the selected model through the configured gateway. */
  run(
    model: `openai/${string}`,
    input: Record<string, unknown>,
    options: {
      gateway: { id: string; skipCache: boolean; collectLog: boolean; requestTimeoutMs: number };
    },
  ): Promise<unknown>;
}

/** Model policy for a Workers AI request. */
interface WorkersRequestOptions {
  maxOutputTokens?: number;
  timeoutMs?: number;
  /** Resolve the request settings for a model. */
  settings(model: string): { effort: 'low' | 'medium' | 'high'; maxOutputTokens: number };
}

/** Request overrides and the default generation output limit. */
export interface WorkersProviderOptions {
  /** Per-generation timeout in milliseconds, at least 1000. */
  timeoutMs?: number;
  /** Per-model settings cannot exceed an explicit shared output cap. */
  settings?: WorkersRequestOptions['settings'];
  maxOutputTokens?: number;
}

function responsesRequest(ai: ResponsesBinding, gatewayId: string, options: WorkersRequestOptions) {
  return async (model: string, body: object, signal?: AbortSignal) => {
    const requestTimeoutMs = requestTimeout(signal, options.timeoutMs ?? 30_000, 1000);
    const { effort, maxOutputTokens } = options.settings(model);
    if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) throw new RangeError('Invalid output limit');
    const cap = Math.min(
      options.maxOutputTokens ?? Infinity,
      'max_output_tokens' in body && typeof body.max_output_tokens === 'number'
        ? Math.min(body.max_output_tokens, maxOutputTokens)
        : maxOutputTokens,
    );
    if (!Number.isSafeInteger(cap) || cap < 1) throw new RangeError('Invalid output limit');
    const raw = await ai.run(
      `openai/${model}`,
      { ...body, reasoning: { effort }, max_output_tokens: cap },
      { gateway: { id: gatewayId, requestTimeoutMs, skipCache: true, collectLog: false } },
    );
    return gatewayResult(raw, 'stream' in body && body.stream === true);
  };
}

// Lazy loading keeps the binding-only Jev helper usable without Responses dependencies.
/** Workers AI binding supporting both decisions and generation. */
export type WorkersProviderBinding = JevBinding & ResponsesBinding;
/** Structured provider (Jev + Responses transport) backed by Workers bindings. */
export function workersProvider(
  ai: WorkersProviderBinding,
  gatewayId: string,
  options: WorkersProviderOptions = {},
): StructuredFactory & { models: Record<Tier, string>; supportsMaxOutputTokens: true } {
  const { timeoutMs, maxOutputTokens } = options;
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
    return {
      jev: workersJev(ai, gatewayId),
      async transport(query, selected) {
        const { responsesTransport } = await import('../responses.js');
        return responsesTransport((model, body) => request(model, body, query.signal))(query, selected);
      },
    };
  };
  return Object.assign(connect, {
    supportsMaxOutputTokens: true as const,
    models: openAiModels(''),
  });
}
