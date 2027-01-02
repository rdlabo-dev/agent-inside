import type { AgentPlugin } from '@agent-inside/core';
import { calculator } from './_runtime/host.js';
import { dimensions } from './_runtime/options.js';
import type { MeasurementOptions } from './_runtime/types.js';

/** Convert measurements or compare them with one limit. Defaults to all five dimensions. */
export function measurements(options: MeasurementOptions = {}): AgentPlugin {
  return calculator('measurements', dimensions(options));
}
