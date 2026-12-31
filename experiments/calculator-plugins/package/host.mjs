import * as engine from './engine.js';
import binary from './binary.js';

let loaded = false;

export function calculator(id, accepts) {
  function acceptsDescription(description) {
    if (!loaded) {
      engine.initSync({ module: Uint8Array.from(atob(binary), c => c.charCodeAt(0)) });
      loaded = true;
    }
    return !accepts || accepts(engine, description);
  }

  return Object.freeze({
    id,
    matchesField(question, field, description) {
      return acceptsDescription(description) && engine.matches_field(id, question, field, description);
    },
    provideReadFacts({ question, field, description, values }) {
      if (!acceptsDescription(description)) return;
      return engine.evaluate([id], question, field, description, values)?.slice(1);
    },
  });
}
