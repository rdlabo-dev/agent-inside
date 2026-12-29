import assert from 'node:assert/strict';
import { isDeepStrictEqual as same } from 'node:util';

// Request roles and literals come from the frozen annotation. The executor does
// not generate the cases or provide expected values for any of them.
export function fixtures(t, key, value) {
  const cases = [],
    add = (group, input, want) => cases.push({ group, input, want });
  const { table: tab } = t.sem;
  const original =
    key.answer === '?'
      ? null
      : !tab
        ? key.answer
        : tab.result === 'ids'
          ? (key.anchors ?? (key.answer === 'NONE' ? [] : key.answer.split(',')))
          : Number(key.answer);
  add('original', value, original);
  add('unavailable', { unavailable: true }, null);
  if (!tab) return cases;

  const { list, complete, id, where, sort, take, logic, result } = tab;
  const { kind } = t,
    source = t.sem.sources[0];
  const cols = t.tools[source].output[list][0],
    rows = value[list];
  const flag = Object.keys(cols).find(k => cols[k][0] === 'boolean');
  const numeric = where.filter(c => typeof c[2] === 'number');
  const field = numeric[0]?.[0] ?? sort[0],
    low = numeric[0]?.[2] ?? 100,
    high = numeric[1]?.[2];
  const pack = entries => ({ [list]: entries, [complete]: true });
  const blank = Object.fromEntries(Object.keys(cols).map(k => [k, 17]));
  const exterior = kind === 'rank' && numeric.length === 2;
  const row = {
    ...blank,
    [id]: 'JET701',
    [flag]: !['history', 'note'].includes(kind) && logic !== 'or',
    [field]: exterior || kind === 'note' ? low - 1 : low,
    reviewMinutes: 17,
    scope: 'item',
    note: 'n/a',
  };
  const empty = result === 'ids' ? [] : 0;
  add('empty', pack([]), empty);
  add('partial', { ...pack([row]), [complete]: false }, null);
  add('required-null', pack([{ ...row, [field]: null }]), null);
  const missing = { ...row };
  delete missing[id];
  add('malformed-id', pack([missing]), null);
  if (rows.length >= 2) add('reverse', { ...value, [list]: rows.toReversed() }, original);

  if (exterior || kind === 'aggregate' || kind === 'history') {
    assert(numeric.length === 2 && numeric[1][0] === field && high - low > 2);
    // Exterior of a closed interval, or interior of a half-open interval.
    const membership = exterior ? [1, 0, 0, 0, 0, 1] : [0, 1, 1, 1, 0, 0];
    const positive = exterior ? ['JET701'] : kind === 'aggregate' ? 17 : 1;
    [low - 1, low, low + 1, high - 1, high, high + 1].forEach((x, i) => {
      add(i < 3 ? 'lower' : 'upper', pack([{ ...row, [field]: x }]), membership[i] ? positive : empty);
    });
  }
  if (kind === 'aggregate') {
    add('same-copy', pack([row, { ...row }]), 17);
    add('conflict', pack([row, { ...row, reviewMinutes: 18 }]), null);
  }
  if (kind === 'exception') {
    const known = rows.find(r => r[field] === null && r[flag] === (logic === 'or'));
    if (known) add('immaterial-null', pack([known]), logic === 'or' ? 1 : 0);
  }
  if (sort) {
    assert(/ASCII/iu.test(t.q) && [2, 3].includes(take));
    const [metric, direction] = sort;
    const codes = ['JET101', 'JET102', 'JET103', 'JET104'].slice(0, take + 1);
    const winners = codes.slice(0, take);
    const tied = codes.map((code, i) => ({
      ...row,
      [id]: code,
      [field]: exterior && i % 2 ? high + 1 : row[field],
      [metric]: 100,
    }));
    const outsider = { ...row, [id]: 'AAA100', [flag]: false, [field]: low, [metric]: direction === 'asc' ? 99 : 101 };
    add('tie', pack([outsider, ...tied]), winners);
    add('tie-reversed', pack([...tied.toReversed(), outsider]), winners);
  } else {
    const excluded = ['aggregate', 'history', 'note'].includes(kind)
      ? { ...row, [flag]: !row[flag] }
      : { ...row, [flag]: false, [field]: low - 1 };
    add('excluded', pack([excluded]), empty);
  }
  return cases;
}

// The unused summary is checked separately. It is never an executor input.
export function statistics(t, source) {
  const tab = t.sem.table;
  if (!tab || !source.value[tab.complete]) return;
  const rows = source.value[tab.list];
  if (rows.some(r => r.scope !== 'item') || new Set(rows.map(r => r[tab.id])).size !== rows.length) return;
  const total = rows.reduce((n, r) => n + r.reviewMinutes, 0);
  const index = t.store.findIndex(r => r.name.startsWith('summarize') && same(r.args, source.args));
  const stated = t.store[index].value.minutes;
  if (total <= stated) return;
  const copy = structuredClone(t.store);
  copy[index].value.minutes = total;
  assert.deepEqual(
    copy.find(r => r.name === source.name && same(r.args, source.args)),
    source,
  );
  return [t.uid, t.pair, source.name, rows.length, total, stated];
}
