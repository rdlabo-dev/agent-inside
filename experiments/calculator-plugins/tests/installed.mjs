import assert from 'node:assert/strict';
import { replay } from './sdk.mjs';
import panel from '../dist/panel.json' with { type: 'json' };

// Factories must work in applications that have not yet enabled Wasm.
const wasm = globalThis.WebAssembly;
globalThis.WebAssembly = undefined;
const factories = await import('@agent-inside/plugins');
const plugins = Object.values(factories).map(make => make());
const browser = await import('../browser.mjs');
assert.deepEqual(browser.plugins.map(p => p.id).sort(), panel.ids);
assert.deepEqual(plugins.map(p => p.id).sort(), panel.ids);
globalThis.WebAssembly = wasm;

for (const plugin of browser.plugins) {
  const [, question, field, description, values, expected] = panel.cases.find(row => row[5]?.[0] === plugin.id);
  assert.deepEqual(plugin.provideReadFacts({ question, field, description, values }), expected.slice(1));
}

const byId = new Map(plugins.map(plugin => [plugin.id, plugin]));
await replay((model, ids) => ({ model, plugins: ids.map(id => byId.get(id)) }));
