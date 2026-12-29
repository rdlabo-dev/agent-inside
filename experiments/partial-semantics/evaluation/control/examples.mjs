// Post hoc prevalence check. Stop each scripted journey at its first model call.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAgent, tool } from '@agent-inside/core';
import { z } from 'zod';
import { booking, wine, restock, draft } from '../../../../test/app-journeys.mjs';
import { typeSuffix } from './native.mjs';
import { schema } from './study.mjs';

function* fields(schema) {
  for (const field of Object.values(schema.properties ?? {})) {
    yield field;
    yield* fields(field);
  }
  if (schema.items) yield* fields(schema.items);
}

function count(schemas) {
  const all = schemas.flatMap(schema => [...fields(schema)]);
  const described = all.filter(f => typeof f.description === 'string');
  // The frozen SC1 renderer expects a flat schema with every field described.
  const properties = { ...described };
  const [shortened] = JSON.parse(schema(1, [{ parameters: { properties } }]));
  const changes = described
    .map((field, i) => ({
      before: field.description,
      after: shortened.parameters.properties[i].description,
    }))
    .filter(row => row.before !== row.after);
  return {
    schemas: schemas.length,
    properties: all.length,
    described: described.length,
    suffixes: all.filter(typeSuffix).length,
    changes,
  };
}

const journeys = [];
for (const [run, ...args] of [
  [booking],
  [wine],
  [restock, 2],
  [restock, 1, false],
  [restock, 1],
  [draft],
  [draft, false],
]) {
  const stop = Error('Captured initial request');
  const model = {
    async doGenerate({ tools = [] }) {
      journeys.push({ journey: run.name, args, ...count(tools.map(t => t.inputSchema)) });
      throw stop;
    },
  };
  await assert.rejects(run(model, ...args), error => error === stop);
}

// Hold the model's proposed call fixed. Observe actual entry into an in-memory handler.
async function probe(store) {
  const calls = [];
  const readStore = tool({
    description: 'Read the requested store',
    inputSchema: z.strictObject({ store }),
    outputSchema: z.string(),
    execute({ store }) {
      calls.push(store);
      return store;
    },
  });
  let first;
  const model = {
    async doGenerate({ tools }) {
      if (first) return { content: [{ type: 'text', text: 'Done' }] };
      first = tools;
      return { content: [{ type: 'tool-call', toolName: 'readStore', input: '{"store":"B"}' }] };
    },
  };
  await createAgent({ model, tools: { readStore } }).run('Read B');
  return { first, calls };
}

const anyStore = await probe(z.string());
const onlyA = await probe(z.string().refine(code => code === 'A'));
assert.deepEqual(onlyA.first, anyStore.first);
assert.deepEqual(anyStore.calls, ['B']);
assert.deepEqual(onlyA.calls, []);

const rows = readFileSync(new URL('../links.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);
function group(source) {
  return count(rows.filter(r => r.source === source).map(r => r.schema));
}

const calls = { anyStore: anyStore.calls, onlyA: onlyA.calls };
console.log(JSON.stringify({ journeys, input: group('input'), output: group('output'), calls }, null, 2));
