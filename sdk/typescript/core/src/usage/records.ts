import { completeTokens } from './cost.js';
import { amount } from './decimal.js';
import type { Sample, UsageRecord } from '../types/usage.js';

// Each attempt owns one sequence. Reading a snapshot never issues new IDs.
export class Meter {
  private readonly records: UsageRecord[] = [];
  constructor(
    private readonly runId: string,
    private readonly recorded?: (entry: UsageRecord) => void,
  ) {}

  private append(entry: Omit<UsageRecord, 'id' | 'runId'>) {
    const id = this.runId + '/' + (this.records.length + 1);
    const record = Object.freeze({ ...entry, runId: this.runId, id });
    this.records.push(record);
    this.recorded?.(record);
  }

  // The known lower bound still counts after a partial report.
  knownTokens = 0;
  private incomplete = false;
  get totalTokens() {
    return completeTokens(this.knownTokens, this.incomplete);
  }

  model(sample: Sample, knownTokens: number) {
    this.knownTokens = knownTokens;
    this.incomplete ||= sample.usageStatus === 'unknown';
    const status = sample.usageStatus ?? 'reported';
    this.append({
      source: sample.model ?? 'model',
      metric: 'model.' + sample.stage,
      quantity:
        status === 'unknown' && !sample.tokens && sample.inputTokens !== 0 && sample.outputTokens !== 0
          ? null
          : sample.tokens,
      unit: 'token',
      status,
      ...(sample.cost !== undefined && {
        cost: Object.freeze({
          amount: amount([sample.cost]),
          currency: 'USD' as const,
        }),
      }),
    });
  }

  tool(name: string) {
    this.append({ source: name, metric: 'tool.dispatch', quantity: 1, unit: 'call', status: 'reported' });
  }

  snapshot() {
    return Object.freeze(this.records.slice());
  }
}
