import { Admission } from '../loop/abi.js';
import { policy } from '../wasm.js';
import { amount } from './decimal.js';
import type { Observation } from '../conversation/observation.js';
import type { Usage } from '../types/result.js';
import { completeTokens, reportedCost, tokenCount } from './cost.js';
import type { Tier } from '../types/provider.js';
import type { Sample, TurnUsage } from '../types/usage.js';

// Report an incomplete count as unknown, even when some calls were metered.
export function publicUsage(usage?: TurnUsage): Usage {
  const { calls = [], totalTokens = 0, cost = 0 } = usage ?? {};
  const core = policy();
  let input = 0;
  let output = 0;
  let incomplete = false;
  for (const call of calls) {
    incomplete ||= call.usageStatus === 'unknown';
    input = core.token_sum(input, tokenCount(call.inputTokens) ?? NaN);
    output = core.token_sum(output, tokenCount(call.outputTokens) ?? NaN);
  }
  return {
    totalTokens: completeTokens(totalTokens, incomplete),
    inputTokens: Number.isNaN(input) ? null : input,
    outputTokens: Number.isNaN(output) ? null : output,
    cost,
    calls,
    entries: [],
    ...(usage?.budgetStopped && { budgetStopped: true }),
  };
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
    const invalid = Number.isNaN(next);
    const cost = reportedCost(sample.cost);
    const recorded: Sample = invalid
      ? { stage: sample.stage, model: sample.model, tokens: 0, usageStatus: 'unknown', cost }
      : { ...sample, usageStatus: sample.usageStatus ?? 'reported', cost };
    samples.push(recorded);
    meter.model(recorded, invalid ? meter.knownTokens : next);
    observation.record(recorded, invalid ? 'failed' : status);
    if (invalid) throw new InvalidUsage('Invalid token count');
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
