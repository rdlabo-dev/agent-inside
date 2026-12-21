// Evaluation fixtures can supply either ready models or a metered factory plus IDs.
import { createAgent } from '@agent-inside/core';

export { sdkOptions } from '../examples/typescript/support/models.mjs';

// A shared scenario chooses its connection before it receives the tool catalog.
export function scenarioAgent({ model, ...options }) {
  if (model && typeof model === 'object' && 'model' in model && !('transport' in model))
    return createAgent({ ...model, ...options });
  return createAgent({ model, ...options });
}

// Each evaluation owns a single conversation, including across agent restarts.
export function singleConversation() {
  let wire;
  return {
    async load() {
      return wire;
    },
    async save(_, state) {
      wire = state;
    },
  };
}
