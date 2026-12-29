// Run from the built workspace with Node 24 and the planning Wasm. No network or credentials.
// Script the same calculation before each read. Only the tool can supply the values.
// The answers exercise the SDK and Wasm executor. They tell us nothing about model accuracy.
import assert from 'node:assert/strict';
import { createAgent, tool } from '@agent-inside/core';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import { finalists, meter } from './meters.mjs';

const fallback = 'Need more data (scripted)';
const question = 'For Cedar, sum the metres of trail sections with a grade of at most 8%. Give the number alone.';
const columns = { id: ['string', 'Section'], grade: ['number', 'Grade (%)'], metres: ['number', 'Length (m)'] };
const fields = Object.entries(columns).map(([key, [type, label]]) => [key, z[type]().describe(label)]);
const listSections = {
  input: { trail: ['string', 'Trail name'] },
  output: { sections: [columns, 'Sections'], complete: ['boolean', 'All pages'] },
  layout: { list: 'sections', id: 'id', complete: 'complete' },
};

async function run(arm, grade, complete) {
  const record = { proposals: [] };
  const receipts = [];
  const decide = meter(arm, { listSections }, record);
  const read = tool({
    description: 'List sections of a trail.',
    inputSchema: z.strictObject({ trail: z.string() }),
    outputSchema: z.strictObject({
      sections: z.array(z.strictObject(Object.fromEntries(fields))),
      complete: z.boolean(),
    }),
    execute(args) {
      assert.deepEqual(args, { trail: 'Cedar' });
      const first = { id: 'A', grade: 4, metres: 820 };
      const value = { complete, sections: [first, { id: 'B', grade, metres: 300 }] };
      receipts.push({ decision: 'read', name: 'listSections', args, value });
      return value;
    },
  });

  // Use the real SDK loop and wire adapter, replacing the transport with two offline responses.
  const adapter = createOpenAI({
    apiKey: 'offline',
    baseURL: 'https://offline.invalid/v1',
    async fetch(_, { body }) {
      const raw = JSON.parse(body);
      const step = decide(raw, receipts, []);
      let item;
      if (step.after) {
        const compact = step.body.tools[0].parameters.properties._plan.properties.operation;
        const where = [['grade', 'lte', 8]];
        const _plan = compact
          ? { operation: 'sum', field: 'metres', where }
          : { aggregate: ['sum', 'metres'], where, render: 'scalar' };
        const args = JSON.stringify({ trail: 'Cedar', _plan });
        const call = { type: 'function_call', name: 'listSections', call_id: 'read1', arguments: args };
        [item] = step.after({ output: [call] }).output;
        record.proposals.push({ args: JSON.parse(item.arguments) });
      } else {
        const text = step.text ?? fallback;
        item = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] };
      }
      return Response.json({
        id: 'offline',
        model: raw.model,
        created_at: 0,
        status: 'completed',
        output: [{ id: 'item', status: 'completed', ...item }],
        usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      });
    },
  }).responses('gpt-6-luna');
  const model = { doGenerate: options => adapter.doGenerate(options) };
  const result = await createAgent({ model, tools: { listSections: read } }).run(question);
  assert.equal(receipts.length, 1);
  assert.equal(record.planState, complete ? 'ok' : 'evidence');
  assert.equal(record.meter.direct, Number(complete));
  const { added, removed, filled, direct } = record.meter;
  const plan = filled === 1 ? 'full' : 'compact';
  return { arm, plan, added, removed, grade, complete, direct, answer: result.output };
}

console.log(question);
console.log('Scripted plans add schema bytes. P removes instruction bytes. No model was called.');
console.log('Each read returns 820 m at 4% and 300 m at the grade shown. Partial results need a follow-up.');
const rows = [];
for (const arm of finalists) {
  for (const [grade, complete, expected] of [
    [8, true, '1120'],
    [9, true, '820'],
    [8, false, fallback],
  ]) {
    const row = await run(arm, grade, complete);
    assert.equal(row.answer, expected);
    rows.push(row);
  }
}
console.table(rows);
