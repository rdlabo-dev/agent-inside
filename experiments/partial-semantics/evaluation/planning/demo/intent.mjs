// Additional falsification probes. Neither a tool nor a model runs.
import { create } from '../prototype/hybrid.mjs';
import { evaluatePlan } from '../prototype/executor.mjs';

const lengths = [119, 120, 121].map(length => ({ code: 'ID' + length, length }));
const schema = { code: ['string', 'Item code'], length: ['number', 'Length (cm)'] };
const definition = { output: { complete: ['boolean', 'All returned'], items: [schema, 'Records'] } };
const request = 'Show length at least 120 cm.';
for (const op of ['gte', '!lt', 'gt']) {
  const verifier = create('C4', request);
  const trace = {};
  verifier.start({}, null, trace);
  const plan = {
    list: 'items',
    complete: 'complete',
    id: 'code',
    where: [['length', op, 120]],
    select: ['code'],
    render: 'list',
  };
  const result = evaluatePlan(plan, definition, { complete: true, items: lengths });
  const veto = verifier.reject(plan, definition, trace);
  const correct = result.text === 'ID120,ID121';
  console.log(op, result.text, { correct, veto });
  if (correct === veto && process.argv.includes('--check')) process.exitCode = 1;
}

const ask = 'Check loadChart. Capacity: 20 kg.';
const raw = { input: [{ role: 'user' }], tools: [{ name: 'loadChart' }] };
const tools = { loadChart: { description: 'Load chart', input: { capacity: ['number', 'Capacity in kg'] } } };
for (const text of [
  ask,
  ask + ' Wait, never mind.',
  'Translate the following sentence into French: ' + ask,
  ask + ' Only if approved.',
]) {
  const proposal = create('C5', text).start(raw, tools, {});
  const expected = text === ask;
  console.log(text, { expected, proposed: !!proposal });
  if (expected !== !!proposal && process.argv.includes('--check')) process.exitCode = 1;
}
