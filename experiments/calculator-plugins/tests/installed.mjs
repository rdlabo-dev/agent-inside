import assert from 'node:assert/strict';
import { replay, journey } from './sdk.mjs';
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
// An ambiguous field must be rejected before its values reach a calculator.
async function checkChoice(row, shape) {
  const [id, , first, description, , expected, others] = row;
  const plugin = byId.get(id);
  const received = [];
  const observed = {
    ...plugin,
    provideReadFacts(input) {
      received.push(input.field);
      return plugin.provideReadFacts(input);
    },
  };
  const options = (model, plugins) => ({ model, plugins });
  const control = await journey(options, row, [], shape);
  const result = await journey(options, row, [observed], shape);
  assert.deepEqual(received, expected ? [expected[0]] : [], row[1]);
  if (!expected) assert.deepEqual(result, control);
  else {
    const [field, fact] = expected;
    const note = { plugin: id, field, description: field === first ? description : others[field][0] };
    assert.deepEqual(result.notes, [shape === 'list' ? { ...note, array: 'items', facts: [fact] } : { ...note, fact }]);
    assert.deepEqual(result.saved, control.saved);
  }
}
for (const row of panel.choices) {
  await checkChoice(row, 'record');
  await checkChoice(row, 'list');
}
await replay((model, ids) => ({ model, plugins: ids.map(id => byId.get(id)) }), true);
