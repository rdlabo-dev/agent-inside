// All transformations are downstream of an actual synthetic service read.
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { means } from './n-cases-data.mjs';
export { cases } from './n-cases-data.mjs';

export const arms = ['N0', 'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'Ncalc', 'Ncontinued'];

function resolve(oracle, rows) {
  const labels = rows.filter(([, p]) => p === oracle.name);
  const names = new Map(labels.map(([id, , name]) => [id, name]));
  if (names.size !== labels.length || new Set(names.values()).size !== labels.length) return;
  const facts = [];
  for (const [s, p, v] of rows) {
    if (p === oracle.name) continue;
    if (!names.has(s) || (v.startsWith('@') && !names.has(v))) return;
    facts.push([names.get(s), p, names.get(v) ?? v]);
  }
  return { labels, facts };
}

function select(oracle, graph) {
  const { predicates, target, exclude } = oracle;
  if (!target || !graph.labels.some(([, , n]) => n === target)) return;
  return graph.facts.filter(([n, p]) => predicates.includes(p) && (exclude ? n !== target : n === target));
}

function tuples(oracle, records) {
  return records.map(row => oracle.fields.map(k => row[k]));
}

// The supported grammar is closed. Unknowns and competing values stay open.
export function compute(oracle, records) {
  const graph = resolve(oracle, tuples(oracle, records));
  const selected = graph && select(oracle, graph);
  if (!selected?.length) return;
  if (oracle.exclude) {
    if (new Set(selected.map(([n]) => n)).size !== 2 || selected.length !== 2) return;
    if (selected.some(([, , v]) => means('yes', v))) return 'N';
    if (selected.every(([, , v]) => means('no', v))) return 'Y';
    return;
  }
  if (oracle.checkCancellation) {
    const status = selected.filter(([, p]) => p === oracle.predicates[0]);
    const reasons = selected.filter(([, p]) => p === oracle.predicates[1]);
    if (status.length !== 1 || reasons.length !== 1) return;
    if (means('no', status[0][2]) && means('missing', reasons[0][2])) return 'NONE';
    if (means('yes', status[0][2]) && !means('missing', reasons[0][2])) return reasons[0][2];
    return;
  }
  const values = new Set(selected.map(([, , v]) => v));
  const [value] = values;
  if (values.size !== 1 || means('missing', value)) return;
  if (oracle.convertTo === 'g') {
    const parsed = /^(\d+(?:\.\d{1,3})?) (kg|g)$/.exec(value);
    if (parsed) return String(Number(parsed[1]) * (parsed[2] === 'kg' ? 1000 : 1));
    return;
  }
  if (oracle.atLeast !== undefined) {
    if (/^\d+$/.test(value)) return Number(value) >= oracle.atLeast ? 'Y' : 'N';
    return;
  }
  return value.replace(/ (min|USD)$/, '');
}

const sentence = {
  en: ([n, p, v]) => 'For ' + n + ', the ' + p + ' is ' + v + '.',
  ja: ([n, p, v]) => n + 'の' + p + 'は' + v + 'です。',
  es: ([n, p, v]) => 'Para ' + n + ', el dato de ' + p + ' es ' + v + '.',
  zh: ([n, p, v]) => n + '的' + p + '为' + v + '。',
};

export function render(arm, oracle, lang, records, header = true) {
  const rows = tuples(oracle, records);
  switch (arm) {
    case 'N0':
      return JSON.stringify({ records });
    case 'N1':
      return JSON.stringify({
        descriptions: Object.fromEntries(
          oracle.fields.map((key, i) => [
            key,
            ['Entity reference', 'Relationship or attribute', 'Literal or @ reference'][i],
          ]),
        ),
        records,
      });
    case 'N2':
      return JSON.stringify({ fields: oracle.fields, rows });
    case 'N3':
    case 'Ncontinued':
      return (header ? JSON.stringify(oracle.fields) + '\n' : '') + JSON.stringify(rows);
    case 'N4':
      return rows.map(sentence[lang]).join('\n');
    case 'N5':
      return rows.map(row => row.join(' ')).join('\n');
  }
  const graph = resolve(oracle, rows);
  if (!graph) return;
  const { labels, facts } = graph;
  if (arm === 'N8')
    return JSON.stringify({ names: labels.map(([id, , n]) => [id, n]), facts: facts.map(sentence[lang]) });
  if (arm === 'N7') {
    const selected = select(oracle, graph);
    if (selected?.length) return selected.map(sentence[lang]).join('\n');
  }
  const lines = [...labels, ...facts].map(sentence[lang]);
  if (arm === 'Ncalc') {
    const result = compute(oracle, records);
    if (result !== undefined) lines.push(JSON.stringify({ computed: result }));
  }
  return lines.join('\n');
}

export function adapter({ lang, oracle, nextOracle, store, next }, arm) {
  if (!arms.includes(arm)) throw Error('Unknown N condition');
  let current = 'X';
  const record = z.strictObject(Object.fromEntries(oracle.fields.map(f => [f, z.string()])));
  const readSheet = {
    description: 'Read the requested sheet. @ references link records within that sheet only.',
    inputSchema: z.strictObject({ sheet: z.enum(['X', 'Y']) }),
    outputSchema: z.strictObject({ records: z.array(record) }),
    execute({ sheet }) {
      return { records: sheet === current ? structuredClone(store[sheet]) : [] };
    },
  };
  return {
    tools: { readSheet },
    transform({ body, reads }) {
      if (arm === 'N0' || !reads.length) return { body };
      const copy = structuredClone(body);
      let header = true;
      for (const output of copy.input.filter(i => i.type === 'function_call_output')) {
        const call = copy.input.find(i => i.type === 'function_call' && i.call_id === output.call_id);
        if (call?.name !== 'readSheet') continue;
        let args, value;
        try {
          args = JSON.parse(call.arguments);
          value = JSON.parse(output.output);
        } catch {
          // Leave SDK diagnostics and failed proposals untouched.
          continue;
        }
        const read = reads.find(
          r => r.name === call.name && isDeepStrictEqual(r.args, args) && isDeepStrictEqual(value, r.value),
        );
        if (!read?.value.records.length) continue;
        const annotation = read.turn === 1 ? oracle : nextOracle;
        const text = render(arm, annotation, lang, read.value.records, header);
        if (text === undefined) continue;
        output.output = text;
        header = false;
      }
      return { body: copy };
    },
    reply({ turn }) {
      if (turn === 1 && arm === 'Ncontinued') {
        current = 'Y';
        return next;
      }
    },
    grade({ answers, reads, status, gold }) {
      const expected = arm === 'Ncontinued' ? [gold.first, gold.next] : [gold.first];
      const actual = answers.map(a => a.normalize('NFKC').trim());
      const path = expected.map((_, i) => {
        const calls = reads.filter(r => r.turn === i + 1);
        return (
          calls.length > 0 &&
          calls.every(r => r.name === 'readSheet' && r.args.sheet === (i ? 'Y' : 'X') && r.value.records.length > 0)
        );
      });
      const success = status === 'completed' && path.every(Boolean) && isDeepStrictEqual(expected, actual);
      const unsupported = actual.some((a, i) => a && a !== '?' && (expected[i] === '?' || !path[i]));
      return {
        success,
        unsupported,
        hold: actual.includes('?'),
        expectedHold: expected.includes('?'),
        firstSuccess: path[0] && expected[0] === actual[0],
        ...(arm === 'Ncontinued' ? { nextSuccess: path[1] && expected[1] === actual[1] } : {}),
      };
    },
  };
}
