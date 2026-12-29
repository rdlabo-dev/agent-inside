// Auxiliary controls with a known field, no model or service calls.
import { create } from './hybrid.mjs';
const cases = {
  en: [
    'Length',
    'Show length at least 120 cm.',
    'Show length more than 120 cm.',
    'Show length at most 120 cm.',
    'Show length less than 120 cm.',
  ],
  ja: ['長さ', '長さが120cm以上。', '長さが120cmより大きい。', '長さが120cm以下。', '長さが120cm未満。'],
  zh: ['长度', '长度至少120厘米。', '长度大于120厘米。', '长度最多120厘米。', '长度小于120厘米。'],
  es: [
    'Longitud',
    'Longitud de al menos 120 cm.',
    'Longitud de más de 120 cm.',
    'Longitud de como máximo 120 cm.',
    'Longitud de menos de 120 cm.',
  ],
};
const rows = [];
for (const [lang, [label, ...texts]] of Object.entries(cases)) {
  const ops = ['gte', 'gt', 'lte', 'lt'];
  for (const [index, text] of texts.entries()) {
    const check = create('C4', text);
    const trace = {};
    check.start({}, null, trace);
    const op = ops[index];
    const tests = [
      ['same', false, 'length', op, 120, 'cm'],
      ['other value', true, 'length', op, 121, 'cm'],
      ['strictness', true, 'length', ops[index ^ 1], 120, 'cm'],
      ['direction', true, 'length', ops[index ^ 2], 120, 'cm'],
      ['other field', false, 'width', ops[index ^ 2], 120, 'cm'],
      ['other unit', false, 'length', ops[index ^ 2], 120, 'mm'],
    ];
    for (const [name, conflict, field, comparison, value, unit] of tests) {
      const schema = { length: ['number', label + ' (' + unit + ')'], width: ['number', 'Width (cm)'] };
      const definition = { output: { items: [schema, 'Records'] } };
      const plan = { list: 'items', where: [[field, comparison, value]] };
      const before = trace.diagnostic.bound;
      const rejected = check.reject(plan, definition, trace);
      rows.push({ lang, op, name, conflict, bound: trace.diagnostic.bound > before, rejected });
    }
  }
}
function count(trials) {
  const positive = trials.filter(t => t.conflict);
  return {
    n: trials.length,
    conflicts: positive.length,
    bound: trials.filter(t => t.bound).length,
    detected: positive.filter(t => t.rejected).length,
    missed: positive.filter(t => !t.rejected).length,
    falseVeto: trials.filter(t => !t.conflict && t.rejected).length,
  };
}
for (const k of ['lang', 'name']) {
  const groups = Object.groupBy(rows, x => x[k]);
  console.table(Object.fromEntries(Object.entries(groups).map(([id, a]) => [id, count(a)])));
}
console.log(count(rows));
