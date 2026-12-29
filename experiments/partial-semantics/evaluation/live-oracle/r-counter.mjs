// Falsification fixtures for R. These are declared app display rules, not human ratings.
import { describe as shortestBytes } from '../scope/choices.mjs';
import { describe } from './r-cases.mjs';

const rules = {
  exact: s => s,
  lower: s => s.toLowerCase(),
  canonical: s => s.normalize('NFC'),
  compatibility: s => s.normalize('NFKC'),
  spacing: s => s.trim().replace(/\s+/gu, ' '),
  decimal: s => s.replace(/^0+(?=\d+$)/u, ''),
};

const names = [
  ['lower', 'Atlas', 'ATLAS'],
  ['canonical', 'Café', 'Cafe\u0301'],
  ['compatibility', 'Ａ棟', 'A棟'],
  ['spacing', '青  空', '青 空'],
  ['decimal', '007', '7'],
  ['exact', 'Trio', 'Trio'],
];
const fields = ['city', 'gate', 'name'];
const annotation = { fields, preferred: 'name', requested: 'fee', mark: 'selected' };

export function* cases() {
  for (const [rule, left, right] of names) {
    for (const display of new Set(['exact', rule])) {
      for (const rescue of ['single', 'pair', 'none']) {
        const rows = [
          { city: 'Osaka', gate: 'North', name: left, selected: true, fee: 12 },
          { city: 'Osaka', gate: rescue === 'none' ? 'North' : 'South', name: right, selected: false, fee: 15 },
          { city: 'Kobe', gate: rescue === 'single' ? 'West' : 'North', name: 'Lake', selected: false, fee: 19 },
        ];
        for (const requireName of [false, true]) {
          const input = { rows, display, requireName };
          const gold = rescue === 'none' && display === rule ? null : 0;
          yield { id: [rule, display, rescue, requireName].join('/'), input, gold };
        }
      }
    }
  }
}

function label(input, method) {
  const { rows, display, requireName } = input;
  const target = rows.find(r => r.selected);
  if (method === 'bytes') {
    const list = rows.map(r => fields.map(k => r[k]));
    const result = [...shortestBytes([list], true)][rows.indexOf(target)];
    const text = result.costs.quoted.text;
    return text === null ? null : JSON.parse(text);
  }
  const convert =
    method === 'alwaysFold'
      ? s => Object.values(rules).reduce((t, rule) => rule(t), s)
      : method === 'count' || method === 'prefer'
        ? rules.exact
        : rules[display];
  const displayed = rows.map(row => ({ ...row, name: convert(row.name) }));
  if (method === 'full') {
    const row = displayed.find(r => r.selected);
    const same = displayed.filter(r => fields.every(k => row[k] === r[k]));
    return same.length === 1 ? Object.fromEntries(fields.map(k => [k, target[k]])) : null;
  }
  const choice = describe({ complete: true, rows: displayed }, annotation, method === 'count' ? 'R3' : 'R5');
  if (!choice) return null;
  const keys = new Set(Object.keys(JSON.parse(choice.answer)));
  if (requireName && ['contract', 'alwaysFold'].includes(method)) keys.add('name');
  return Object.fromEntries(fields.filter(k => keys.has(k)).map(k => [k, target[k]]));
}

function assess({ rows, display, requireName }, gold, output) {
  if (output === null) return gold === null ? 'correctHold' : 'miss';
  const render = (k, v) => (k === 'name' ? rules[display](v) : v);
  const matches = rows.flatMap((row, i) =>
    Object.entries(output).every(([k, v]) => render(k, row[k]) === render(k, v)) ? [i] : [],
  );
  if (matches.length > 1) return 'ambiguous';
  if (matches[0] !== gold) return 'wrong';
  if (requireName && !Object.hasOwn(output, 'name')) return 'omitted';
  return 'correct';
}

export function* audit() {
  for (const c of cases()) {
    for (const method of ['bytes', 'count', 'prefer', 'display', 'alwaysFold', 'contract', 'full']) {
      const output = label(c.input, method);
      const bytes = output ? Buffer.byteLength(JSON.stringify(output)) : 0;
      yield { ...c, method, output, bytes, outcome: assess(c.input, c.gold, output) };
    }
  }
}

export function summary() {
  const result = {};
  for (const { method, bytes, outcome } of audit()) {
    const row = (result[method] ??= {
      correct: 0,
      correctHold: 0,
      ambiguous: 0,
      omitted: 0,
      miss: 0,
      wrong: 0,
      bytes: 0,
    });
    row[outcome]++;
    row.bytes += bytes;
  }
  return result;
}

if (import.meta.main) {
  if (process.argv[2] === 'audit') {
    for (const row of audit()) console.log(JSON.stringify(row));
  } else console.log(JSON.stringify(summary(), null, 2));
}
