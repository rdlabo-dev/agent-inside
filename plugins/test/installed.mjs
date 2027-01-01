import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { factories } from './factories.mts';
import { journey, replay } from './sdk.mjs';
import { calculate, invoke } from './invoke.mts';
import panel from '../dist/panel.json' with { type: 'json' };

function manifest(name) {
  return JSON.parse(readFileSync('node_modules/@agent-inside/' + name + '/package.json', 'utf8'));
}

const core = manifest('core');
for (const id of panel.ids) {
  const name = id === 'zero-probe' ? id : 'plugins';
  const pkg = manifest(name);
  assert.equal(pkg.name, '@agent-inside/' + name);
  assert.equal(pkg.version, core.version);
  assert.equal(pkg.peerDependencies[core.name], core.version);
}

// Node uses Wasm to load .mts. Construct the calculators and load the browser bundle without it.
const wasm = globalThis.WebAssembly;
globalThis.WebAssembly = undefined;
const plugins = factories.map(make => make());
const browser = await import('../browser.mjs');
globalThis.WebAssembly = wasm;
assert.deepEqual(
  plugins.map(p => p.id),
  panel.ids,
);
assert.deepEqual(
  browser.plugins.map(p => p.id),
  panel.ids,
);

for (const plugin of browser.plugins) {
  const [, question, field, description, values, expected] = panel.cases.find(row => row[5]?.[0] === plugin.id);
  assert.deepEqual(calculate(plugin, question, field, description, values), expected.slice(1));
  let calls = 0;
  for (const input of [
    { step: 0, question },
    { step: 1, question: 'Hello there!' },
  ]) {
    const output = plugin.hooks.beforeGenerate({
      ...input,
      tools: [],
      answerOnly: false,
      getReads() {
        calls++;
        return [];
      },
    });
    assert.equal(output, undefined);
  }
  assert.equal(calls, 0, plugin.id);
}

const byId = new Map(plugins.map(plugin => [plugin.id, plugin]));

for (const [name, id, question, rows, expected] of panel.columns) {
  const reads = rows.map(([tool, outputSchema, result], slot) => ({
    tool: { name: tool, description: 'Read a measurement', inputSchema: { type: 'object' }, outputSchema },
    args: { slot },
    result,
  }));
  assert.deepEqual(invoke(byId.get(id), question, reads), expected ?? undefined, name);
}

// Check which plugin actually proposed a note, before the SDK can reject it.
function observe(plugin, received) {
  return {
    id: plugin.id,
    hooks: {
      beforeGenerate(input) {
        const output = plugin.hooks.beforeGenerate(input);
        for (const { text } of output?.notes ?? []) received.push([plugin.id, JSON.parse(text).calculation.field]);
        return output;
      },
    },
  };
}

async function checkChoice(row, shape) {
  const [id, question, first, description, , expected, others] = row;
  const control = await journey(row, [], shape);
  assert.deepEqual(control.notes, []);
  let reference = expected ? undefined : control;
  for (const ids of panel.setups) {
    if (!ids.includes(id)) continue;
    const received = [];
    const result = await journey(
      row,
      ids.map(key => observe(byId.get(key), received)),
      shape,
    );
    assert.deepEqual(received, expected ? [[id, expected[0]]] : [], question);
    if (reference) {
      assert.deepEqual(result, reference, question);
      continue;
    }
    const [field, fact] = expected;
    const note = { plugin: id, field, description: field === first ? description : others[field][0] };
    assert.deepEqual(result.notes, [shape === 'list' ? { ...note, array: 'items', facts: [fact] } : { ...note, fact }]);
    assert.deepEqual(result.requests[0], control.requests[0]);
    assert.deepEqual(result.saved, control.saved);
    reference = result;
  }
}

for (const row of panel.choices) {
  await checkChoice(row, 'record');
  await checkChoice(row, 'list');
}
console.log(JSON.stringify(await replay(byId)));
