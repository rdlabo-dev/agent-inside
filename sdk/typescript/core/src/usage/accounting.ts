import { policy } from '../wasm.js';
import { amount, price } from './decimal.js';
import type { Observation } from '../conversation/observation.js';
import { usageSummary, reportedCost, tokenCount } from './cost.js';
import type { Tier } from '../types/provider.js';
import type { Sample, Rates, TurnUsage } from '../types/usage.js';

export function tokenTotal(
  calls: readonly { inputTokens?: number | null; outputTokens?: number | null }[],
  field: 'inputTokens' | 'outputTokens',
): number | null {
  let total = 0;
  for (const call of calls) {
    const count = tokenCount(call[field]);
    total = policy().token_sum(total, count ?? NaN);
    if (Number.isNaN(total)) return null;
  }
  return total;
}

export class InvalidUsage extends RangeError {}

// Rates are per million tokens. Provider-reported cost takes precedence.
// Unknown costs must not turn into a misleading zero or partial total.
export function usageLedger(observation: Observation, rates?: Rates, limitTokens?: number) {
  let tokens = 0;

  // Admission only. Always account for the complete response that crossed
  // the threshold, including work completed during cancellation.
  function canStart() {
    if (limitTokens !== undefined) {
      const { totalTokens } = usageSummary({ totalTokens: tokens, calls: samples });
      if (policy().token_stop(totalTokens ?? NaN, limitTokens)) observation.budgetStopped = true;
    }
    return !observation.budgetStopped;
  }
  let difficulty: Tier | undefined;
  const samples: Sample[] = [];
  function add(sample: Sample, status?: 'failed' | 'cancelled') {
    // Normalize provider metadata before pricing, tracing or publishing it.
    sample = { ...sample };
    for (const field of ['inputTokens', 'outputTokens', 'cachedInputTokens'] as const)
      if (tokenCount(sample[field]) === undefined) delete sample[field];
    if (tokenCount(sample.retryAfterMs) === undefined) delete sample.retryAfterMs;
    if (typeof sample.model !== 'string') delete sample.model;
    if (sample.usageStatus !== undefined && !['reported', 'estimated', 'unknown'].includes(sample.usageStatus))
      sample.usageStatus = 'unknown';
    if (sample.stage === 'generate' && difficulty) sample.difficulty = difficulty;
    // Reject invalid increments before they can reduce spend or poison usage.
    const next = policy().token_sum(tokens, tokenCount(sample.tokens) ?? NaN);
    if (Number.isNaN(next)) {
      const invalid = {
        stage: sample.stage,
        model: sample.model,
        tokens: 0,
        usageStatus: 'unknown' as const,
        cost: reportedCost(sample.cost),
        costStatus: reportedCost(sample.cost) === undefined ? ('unknown' as const) : ('reported' as const),
      };
      samples.push(invalid);
      observation.meter.model(invalid);
      observation.record(invalid, 'failed');
      throw new InvalidUsage('Invalid token count');
    }
    tokens = next;
    const billed = reportedCost(sample.cost);
    const exact = price(sample, sample.model ? rates?.[sample.model] : undefined, billed);
    const cost = reportedCost(Number(exact));
    const usageStatus = sample.usageStatus ?? 'reported';
    const costStatus = cost === undefined ? 'unknown' : billed === undefined ? 'estimated' : 'reported';
    samples.push({ ...sample, usageStatus, costStatus, cost });
    observation.meter.model(samples.at(-1)!, exact);
    observation.record(samples.at(-1)!, status);
  }
  function total(): TurnUsage {
    const entries = observation.meter.snapshot();
    const charges = entries.filter(entry => entry.unit === 'token');
    const cost = charges.some(entry => !entry.cost)
      ? null
      : (reportedCost(Number(amount(charges.map(entry => [entry.cost!.amount, 1])))) ?? null);
    return {
      calls: samples.map(sample => ({ ...sample })),
      entries,
      totalTokens: tokens,
      ...(observation.budgetStopped && { budgetStopped: true as const }),
      cost,
    };
  }
  return {
    add,
    observation,
    total,
    canStart,
    route(tier: Tier, selected: Tier = tier, confidence?: number) {
      observation.route(tier, selected, confidence);
      difficulty = tier;
    },
  };
}
