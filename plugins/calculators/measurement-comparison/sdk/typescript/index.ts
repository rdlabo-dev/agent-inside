import type { AgentPlugin } from '@agent-inside/core';
import { calculator } from './_runtime/host.js';
import { dimensions } from './_runtime/options.js';
import type { MeasurementOptions } from './_runtime/types.js';

/** Compare each measurement against a single bound. Omit dimensions to enable all five. */
export function measurementComparison(options: MeasurementOptions = {}): AgentPlugin {
  return calculator('measurement-comparison', dimensions(options));
}
