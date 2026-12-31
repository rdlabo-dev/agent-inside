import * as engine from './engine.js';
import binary from './binary.js';

let loaded = false;

export function calculator(id, accepts) {
  return Object.freeze({
    id,
    provideReadFacts({ question, field, description, values }) {
      if (!loaded) {
        engine.initSync({ module: Uint8Array.from(atob(binary), c => c.charCodeAt(0)) });
        loaded = true;
      }
      if (accepts && !accepts(engine, description)) return;
      return engine.evaluate([id], question, field, description, values)?.slice(1);
    },
  });
}
