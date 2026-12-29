// Measure the serialized provider request. The fetch stub never opens a connection.
import { createOpenAI } from '@ai-sdk/openai';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { jobs, schema } from './study.mjs';

export function catalogs() {
  const original = JSON.parse(schema(0));
  const qualified = structuredClone(original);
  for (const tool of qualified) {
    const { store, guests, day } = tool.parameters.properties;
    store.description = 'Store code (keep leading zeros)';
    guests.description = 'Party size (including children)';
    day.description = 'Visit date (venue local time)';
    if (tool.name === 'waitlist') guests.minimum = 0;
  }
  return new Map([
    ['original', original],
    ['qualified', qualified],
  ]);
}

export function typeSuffix({ type, description }) {
  if (typeof type !== 'string' || typeof description !== 'string') return;
  const suffix = ' (' + type + ')';
  if (description.endsWith(suffix)) return suffix;
}

export function suffixOnly(tools) {
  const copy = structuredClone(tools);
  for (const tool of copy) {
    for (const field of Object.values(tool.parameters.properties)) {
      const suffix = typeSuffix(field);
      if (suffix) field.description = field.description.slice(0, -suffix.length);
    }
  }
  return copy;
}

// Validate everything except the three known redundant annotations independently.
function inspect(payload, tools) {
  const lost = [];
  const known = new Map([
    ['Store code (string)', 'Store code'],
    ['Party size (integer)', 'Party size'],
    ['Visit date (string)', 'Visit date'],
  ]);
  const expected = tools.map(t => ({ type: 'function', ...t, strict: false }));
  for (const [i, tool] of payload.tools.entries()) {
    for (const [name, field] of Object.entries(tool.parameters.properties)) {
      const original = expected[i].parameters.properties[name].description;
      if (field.description !== original && (!known.has(original) || field.description !== known.get(original)))
        lost.push(tool.name + '.' + name);
      field.description = original;
    }
  }
  assert.deepEqual(payload.tools, expected);
  return lost;
}

async function serialize(tools, question, summary) {
  let body;
  const adapter = createOpenAI({
    apiKey: 'offline-only',
    baseURL: 'https://example.invalid/v1',
    async fetch(_url, init) {
      assert.equal(body, undefined);
      body = init.body;
      return Response.json({ id: 'stub', created_at: 0, model: 'fixture', output: [] });
    },
  });
  const result = await adapter.responses('fixture').doGenerate({
    tools: tools.map(({ name, description, parameters }) => ({
      type: 'function',
      name,
      description,
      inputSchema: parameters,
    })),
    prompt: [
      ...(summary ? [{ role: 'system', content: summary }] : []),
      { role: 'user', content: [{ type: 'text', text: question }] },
    ],
  });
  assert.deepEqual(result.warnings, []);
  return body;
}

export async function capture() {
  const rows = [];
  for (const [panel, tools] of catalogs()) {
    for (const { id, key: question } of jobs()) {
      if (id !== 'SC0') continue;
      for (const i of [0, 1, 2, 'suffix', 3, 4, 5, 6, 7]) {
        const native =
          i === 'suffix' ? suffixOnly(tools) : i <= 2 ? JSON.parse(schema(i, tools)) : structuredClone(tools);
        const summary = typeof i === 'number' && i > 2 ? schema(i, tools) : undefined;
        const arm = i === 'suffix' ? i : (summary ? 'SC0+' : '') + 'SC' + i;
        const body = await serialize(native, question, summary);
        rows.push({ panel, question, arm, body, lost: inspect(JSON.parse(body), tools) });
      }
    }
  }
  return rows;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const row of await capture()) console.log(JSON.stringify(row));
}
