import { Admission } from '../loop/abi.js';
import { policy } from '../wasm.js';
import { amount } from './decimal.js';
import type { Observation } from '../conversation/observation.js';
import { reportedCost, tokenCount } from './cost.js';
import type { Tier } from '../types/provider.js';
import type { Sample, TurnUsage } from '../types/usage.js';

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

// Unknown costs must not turn into a misleading zero or partial total.
export function usageLedger(observation: Observation, limitTokens?: number) {
  const { meter } = observation;
  // Admission only. Always account for the complete response that crossed
  // the threshold, including work completed during cancellation.
  function canStart(hasSteps = true) {
    if (hasSteps && limitTokens === undefined) return !observation.budgetStopped;
    const admission = policy().admission(hasSteps, meter.totalTokens ?? NaN, limitTokens ?? NaN);
    if (admission === Admission.Budget) observation.budgetStopped = true;
    return admission === Admission.Allow && !observation.budgetStopped;
  }
  let difficulty: Tier | undefined;
  const samples: Sample[] = [];
  function add(sample: Sample, status?: 'failed' | 'cancelled') {
    // Normalize provider metadata before tracing or publishing it.
    sample = { ...sample };
    for (const field of ['inputTokens', 'outputTokens', 'cachedInputTokens'] as const)
      if (tokenCount(sample[field]) === undefined) delete sample[field];
    if (tokenCount(sample.retryAfterMs) === undefined) delete sample.retryAfterMs;
    if (typeof sample.model !== 'string') delete sample.model;
    if (sample.usageStatus !== undefined && !['reported', 'estimated', 'unknown'].includes(sample.usageStatus))
      sample.usageStatus = 'unknown';
    if (sample.stage === 'generate' && difficulty) sample.difficulty = difficulty;
    // Reject invalid increments before they can reduce spend or poison usage.
    const next = policy().token_sum(meter.knownTokens, tokenCount(sample.tokens) ?? NaN);
    if (Number.isNaN(next)) {
      const invalid = {
        stage: sample.stage,
        model: sample.model,
        tokens: 0,
        usageStatus: 'unknown' as const,
        cost: reportedCost(sample.cost),
      };
      samples.push(invalid);
      meter.model(invalid, meter.knownTokens);
      observation.record(invalid, 'failed');
      throw new InvalidUsage('Invalid token count');
    }
    const cost = reportedCost(sample.cost);
    const usageStatus = sample.usageStatus ?? 'reported';
    const recorded = { ...sample, usageStatus, cost };
    samples.push(recorded);
    meter.model(recorded, next);
    observation.record(recorded, status);
  }
  function total(): TurnUsage {
    const charges = samples.map(sample => sample.cost);
    const cost = charges.every(charge => charge !== undefined) ? (reportedCost(Number(amount(charges))) ?? null) : null;
    return {
      calls: samples.map(sample => ({ ...sample })),
      totalTokens: meter.knownTokens,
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
