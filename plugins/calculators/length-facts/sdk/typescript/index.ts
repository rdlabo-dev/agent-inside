import type { AgentPlugin } from '@agent-inside/core';
import { calculator } from '#calculator';

/** Annotate each reading with a length comparison. The app decides which items qualify. */
export function lengthFacts(): AgentPlugin {
  return calculator('length-facts');
}
