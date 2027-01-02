import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
const arm = process.argv[2];
assert(['A', 'D'].includes(arm));
const entry = new URL('../../../dist/' + arm + '/dist/index.js', import.meta.url).href;
registerHooks({
  resolve(name, ctx, next) {
    return name === '@agent-inside/core' ? { url: entry, shortCircuit: true } : next(name, ctx);
  },
});
await import('../../../test/plugins.mjs');
await import('../../../test/plugin-controls.mjs');
await import('../../../test/agent.mjs');
