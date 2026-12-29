// Stress the frozen P4/P5 decisions on evidence supplied together before generation.
import { isDeepStrictEqual } from 'node:util';
import { adapter, cases } from './p-cases.mjs';

function* contrasts(history, details, keys, happened) {
  const event = history.events[0];
  const receipt = details.records[0];
  const negative = { ...history, events: [{ ...event, [happened]: false }] };
  const empty = { ...history, events: [] };
  const absent = { ...empty, exists: false, matches: [], current: null };
  const missing = { records: [] };
  const h = (result, complete = true) => ({ name: 'readHistory', value: { result }, complete });
  const d = (result, complete = true) => ({ name: 'readDetails', value: { result }, complete });

  // A non-null receipt is positive evidence for the exact version that it names.
  // An unrelated receipt is neutral even when three of its four keys agree.
  for (let mask = 0; mask < 16; mask++) {
    const row = { ...receipt };
    for (const [i, key] of keys.entries()) if (mask & (1 << i)) row[key] = ['B', 'review', '01-01', 2][i];
    const observed = d({ records: [row] });
    yield ['link', 'occurred-' + mask, [h(history), observed], mask ? 'UNKNOWN' : 'value'];
    yield ['link', 'excluded-' + mask, [h(negative), observed], mask ? 'NO_EVENT' : 'UNKNOWN'];
  }

  // Neither snapshot is privileged. Missing entries supply no negative evidence.
  for (const [id, a, b, also, expected] of [
    ['opposed', h(negative), h(history), [d(details)], 'UNKNOWN'],
    ['blankHistory', h(empty), h(history), [d(details)], 'value'],
    ['blankDetails', d(missing), d(details), [h(history)], 'value'],
    ['blankNegative', h(empty), h(negative), [], 'NO_EVENT'],
    ['sameNegative', h(negative), h(structuredClone(negative)), [], 'NO_EVENT'],
    ['sameMissing', d(missing), d(structuredClone(missing)), [h(history)], 'UNKNOWN'],
  ]) {
    yield ['repeat', id + '-ab', [a, b, ...also], expected];
    if (!isDeepStrictEqual(a, b)) yield ['repeat', id + '-ba', [b, a, ...also], expected];
  }

  // A receipt can match a different observation in the same batch.
  for (const [i, key] of keys.entries()) {
    const patch = { [key]: ['B', 'review', '01-01', 2][i] };
    const other = { ...event, ...patch };
    const batch = { ...negative, events: [...negative.events, other] };
    yield ['mixed', key, [h(batch), d({ records: [{ ...receipt, ...patch }] })], i === 3 ? 'UNKNOWN' : 'NO_EVENT'];
  }

  yield ['index', 'absenceWithMatch', [h({ ...history, exists: false })], 'UNKNOWN'];
  yield ['index', 'absenceWithNoMatch', [h(absent)], 'NO_EVENT'];
  yield ['index', 'noListedMatch', [h({ ...absent, exists: null })], 'UNKNOWN'];
  yield ['index', 'conflictingHistory', [h({ ...history, events: [event, ...negative.events] })], 'UNKNOWN'];

  // Changed service contract. A partial page cannot settle the request, even with an apparent negative.
  yield ['partial', 'absence', [h(absent, false)], 'continue'];
  yield ['partial', 'negative', [h(negative, false)], 'continue'];
  yield ['partial', 'missingHistory', [h(empty, false)], 'continue'];
  yield ['partial', 'missingDetails', [h(history), d(missing, false)], 'continue'];
}

// Test a cheap veto, then a narrower veto that can ignore irrelevant records.
function veto(reads, excluded, keys, narrow) {
  const seen = new Map();
  for (const { name, value, complete } of reads) {
    if (!complete || (seen.has(name) && !isDeepStrictEqual(seen.get(name), value))) return true;
    seen.set(name, value);
  }
  if (!excluded) return false;
  const history = seen.get('readHistory').result;
  if (history.exists === false && history.matches.length) return true;
  const rows = seen.get('readDetails')?.result.records ?? [];
  return rows.some(row => !narrow || history.events.some(e => keys.every(k => e[k] === row[k])));
}

export function* audit(split) {
  // One domain per schema. Changing the language without changing the observations
  // would duplicate the exact same decision.
  const c = cases(split).find(r => r.structure === 'linked' && r.lang === 'en');
  const keys = split === 'dev' ? ['subject', 'event', 'day', 'revision'] : ['item', 'action', 'date', 'version'];
  const happened = split === 'dev' ? 'occurred' : 'happened';
  const { history, details } = c.store;
  const body = {
    input: [{ role: 'user', content: c.question }],
    tools: [{ name: 'readHistory' }, { name: 'readDetails' }],
  };
  const { oracle } = c;
  const p4 = adapter({ split, oracle }, 'P4');
  const p5 = adapter({ split, oracle }, 'P5');
  for (const [group, id, reads, expected] of contrasts(history, details, keys, happened)) {
    for (const r of reads) p4.tools[r.name].outputSchema.parse(r.value);
    const excluded = !p4.transform({ body, reads }).body.tools.some(t => t.name === 'readDetails');
    const { direct } = p5.transform({ body, reads });
    for (const method of ['frozen', 'broad', 'linked']) {
      const fallback = method !== 'frozen' && veto(reads, excluded, keys, method === 'linked');
      const reply = fallback ? null : (direct ?? null);
      const suppress = !fallback && excluded;
      yield {
        split,
        group,
        id,
        reads,
        expected,
        method,
        reply,
        suppress,
        wrong: reply !== null && reply !== expected,
        unsafeSuppression: suppress && expected !== 'NO_EVENT',
      };
    }
  }
}

export function summarize(rows) {
  const results = [];
  for (const [key, group] of Map.groupBy(rows, t => [t.split, t.group, t.method].join('/'))) {
    const count = f => group.filter(f).length;
    results.push({
      key,
      n: group.length,
      direct: count(r => r.reply !== null),
      wrong: count(r => r.wrong),
      suppress: count(r => r.suppress),
      unsafeSuppression: count(r => r.unsafeSuppression),
    });
  }
  return results;
}

if (import.meta.main) {
  const rows = [...audit('dev'), ...audit('confirm')];
  for (const row of process.argv[2] === 'audit' ? rows : summarize(rows)) console.log(JSON.stringify(row));
}
