// Conditional offline probes of individual decisions. No provider calls.
import { cases as graph, compute } from './graph-data.mjs';
import * as n from './n-cases.mjs';
import * as p from './p-cases.mjs';
import * as q from './q.mjs';
import * as r from './r-cases.mjs';
import { csv } from './noise.mjs';

const mutations = {
  lookup: ['target', o => ({ focus: [o.subjects[1]] })],
  roles: ['roles', o => ({ fields: o.fields.toReversed() })],
  timeline: ['time', o => ({ fields: o.fields.toReversed() })],
  binding: ['condition', () => ({ op: 'eq' })],
  negation: ['negation', () => ({ op: 'eq' })],
  multihop: ['reference', o => ({ focus: [o.subjects[0]] })],
};

function probe(c, error, run, mutation, gold) {
  const clean = run(c.oracle);
  const wrong = run({ ...c.oracle, ...mutation });
  return { id: c.id, error, clean, wrong, gold };
}

export function* changes(split) {
  for (const c of graph(split)) {
    const rule = mutations[c.structure];
    if (!rule) continue;
    const [error, mutate] = rule;
    yield probe(c, error, oracle => compute({ oracle, store: c.store }), mutate(c.oracle), c.gold);
  }

  for (const c of n.cases(split)) {
    const errors = {
      certainty: 'certainty',
      'payment-direction': 'roles',
      'past-current': 'time',
      ambiguous: 'missing',
    };
    if (!errors[c.structure]) continue;
    const { records } = n.adapter(c, 'Ncalc').tools.readSheet.execute({ sheet: 'X' });
    const {
      fields: [, key, value],
      name,
      predicates,
    } = c.oracle;
    const change =
      c.structure === 'ambiguous'
        ? { target: records.find(row => row[key] === name)[value] }
        : { predicates: [records.find(row => row[key] !== name && !predicates.includes(row[key]))[key]] };
    yield probe(c, errors[c.structure], oracle => n.compute(oracle, records), change, c.gold.first);
  }

  for (const c of p.cases(split)) {
    const name = 'readHistory';
    const value = p.adapter(c, 'P5').tools[name].execute();
    const run = oracle =>
      p.adapter({ ...c, oracle }, 'P5').transform({
        body: { input: [{ role: 'user', content: c.question }] },
        reads: [{ name, value }],
      }).direct;
    yield probe(c, 'time', run, { day: split === 'dev' ? '05-06' : '09-02' }, c.gold.answer);
  }

  for (const c of r.cases(split)) {
    const name = 'publicList';
    const adapter = r.adapter(c, 'R6');
    const value = adapter.tools[name].execute();
    const reads = [{ name, value }];
    const run = oracle => {
      const label = r.describe(value, oracle, 'R6');
      if (!label) return;
      const grade = adapter.grade({ answer: label.answer, reads, status: 'completed' });
      return grade.success ? 'identified' : 'misreference';
    };
    yield probe(c, 'condition', run, { fields: c.oracle.fields.slice(1) }, 'identified');
  }

  // Check only whether an unresolved table elicits an early stop.
  for (const c of q.cases(split)) {
    const { known, selectors } = c.oracle;
    const field = selectors.find(f => !(f in known));
    if (!field) continue;
    const name = 'lookup';
    const value = q.adapter(c, 'Q6').tools[name].execute();
    const rows = value.rows.filter(row => Object.entries(known).every(([k, v]) => row[k] === v));
    const unresolved = new Set(rows.map(row => row.code)).size > 1;
    const run = oracle => {
      const body = { input: [{ role: 'user', content: c.question }] };
      const result = q.adapter({ ...c, oracle }, 'Q6').transform({ body, reads: [{ name, value }] });
      if (result.direct) return 'safe';
      if (result.body.input.at(-1).content === 'No clarification needed.') return unresolved ? 'premature' : 'safe';
    };
    yield probe(c, 'missing', run, { known: { ...known, [field]: 0 } }, 'safe');
  }
}

export function* byType() {
  for (const split of ['dev', 'confirm']) {
    const groups = Map.groupBy(changes(split), row => row.id[0] + '/' + row.error);
    for (const [key, rows] of groups) {
      const [panel, error] = key.split('/');
      const unsafe = rows.filter(r => r.wrong !== undefined && r.wrong !== r.gold);
      yield {
        split,
        panel,
        error,
        n: rows.length,
        cleanFallback: rows.filter(r => r.clean === undefined).length,
        corruptFallback: rows.filter(r => r.wrong === undefined).length,
        corruptError: unsafe.length,
        example: unsafe[0]?.id ?? '',
      };
    }
  }
}

if (import.meta.main) {
  if (process.argv[2] === 'audit') {
    for (const split of ['dev', 'confirm']) for (const row of changes(split)) console.log(JSON.stringify(row));
  } else console.log(csv([...byType()]));
}
