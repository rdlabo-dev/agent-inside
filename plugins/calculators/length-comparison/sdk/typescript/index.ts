import type { AgentPlugin } from '@agent-inside/core';
import { calculator } from './_runtime/host.js';

/** Annotate each reading with a length comparison. The app decides which items qualify. */
export function lengthComparison(): AgentPlugin {
  return calculator('length-comparison');
}
