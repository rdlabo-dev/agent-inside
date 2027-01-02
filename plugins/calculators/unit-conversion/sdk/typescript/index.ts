import type { AgentPlugin } from '@agent-inside/core';
import { calculator } from './_runtime/host.js';
import { dimensions } from './_runtime/options.js';
import type { MeasurementOptions } from './_runtime/types.js';

/** Add exact conversions to the next model request. Omit dimensions to enable all five. */
export function unitConversion(options: MeasurementOptions = {}): AgentPlugin {
  return calculator('unit-conversion', dimensions(options));
}
