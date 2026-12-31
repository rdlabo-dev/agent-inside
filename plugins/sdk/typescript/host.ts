import type { ReadFactsPlugin } from '@agent-inside/core';
import * as engine from './engine.js';
import decode from './binary.js';
import type { Filter } from './types.js';

let loaded = false;

export function calculator(id: string, accepts?: Filter): ReadFactsPlugin {
  function acceptsDescription(description: string) {
    if (!loaded) {
      engine.initSync({ module: decode() });
      loaded = true;
    }
    return !accepts || accepts(engine, description);
  }

  return Object.freeze({
    id,
    matchesField(question, field, description) {
      return acceptsDescription(description) && engine.matches_field(question, field, description);
    },
    provideReadFacts({ question, field, description, values }) {
      if (!acceptsDescription(description)) return;
      return engine.evaluate(question, field, description, [...values]);
    },
  });
}
