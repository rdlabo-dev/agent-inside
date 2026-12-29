import { readFileSync } from 'node:fs';
import { createParser } from './index.mjs';
import { labelResult } from './evaluation/labels.mjs';

const p = createParser(readFileSync(new URL('dist/partial.wasm', import.meta.url)));
const question = '明日の19時以降で、4人入れる禁煙席を探して。予約はまだしないで。';
const budget = '4人で19時以降、1人5000円以下の席を探して。';
const tables = p.register(
  {
    name: 'tables',
    description: 'Find available tables for dinner',
    inputSchema: {
      type: 'object',
      properties: {
        guests: { type: 'integer', description: 'Number of guests' },
        after: { type: 'string', description: 'Earliest dining time' },
      },
      required: ['guests', 'after'],
    },
    outputSchema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          time: { type: 'string' },
          capacity: { type: 'integer' },
          price: { type: 'number', description: 'Price per person in JPY' },
        },
      },
    },
  },
  'tables-v1',
);
const ctx = { turn: 1, call: 'r1' };
const request = p.text(question, { turn: 1 });
const limits = p.text(budget, { turn: 2 });
const args = p.observe(tables.inputSchema, { guests: 4, after: '19:00' }, ctx);
const result = p.observe(tables.outputSchema, [{ time: '19:30', capacity: 6, price: 4500 }], ctx);
const gauge = {
  name: 'readLength',
  outputSchema: { type: 'object', properties: { length: { type: 'number', description: 'Length in cm' } } },
};
const reading = { length: 120 };
const actual = p.observe(p.register(gauge).outputSchema, reading, { turn: 3, call: 'r2' });
// A separate control for a known public field. No parser needed to carry its label.
const labeled = labelResult(gauge.outputSchema.properties, reading);
const checks = Object.fromEntries(
  ['Length is 1.2 m.', 'Length is 120 m.', 'Width is 120 m.'].map(s => [s, p.match(s, actual)?.decision ?? 'unknown']),
);
const data = { request, limits, tables, args, result, actual, checks, labeled };
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(data, null, 2));
} else {
  for (const g of [request, limits, ...Object.values(tables), args, result]) {
    console.log(g.source, g.context);
    for (const { from, to, relation, evidence } of g.edges) {
      const a = g.nodes[from],
        b = g.nodes[to];
      console.log(' ', a.mode, a.value ?? a.anchor.path, relation, b.value ?? b.anchor.path, evidence.level);
    }
  }
  console.log('guests / capacity', p.match(budget, result)?.decision ?? 'unknown');
  console.log('tool result with its public label', JSON.stringify(labeled));
  console.log(checks);
}
