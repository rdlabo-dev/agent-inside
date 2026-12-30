// The fixtures guarantee one basis per numeric column. JSON types alone cannot do this.
// Preserve every observation. Each group gives one-based row positions with equal values.
export function orders(rows) {
  const columns = [];
  for (const key of Object.keys(rows[0] ?? {})) {
    if (!rows.every(row => Object.hasOwn(row, key) && Number.isSafeInteger(row[key]))) continue;
    const groups = new Map();
    for (const [i, row] of rows.entries()) {
      const value = row[key];
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(i + 1);
    }
    const values = [...groups.keys()].sort((a, b) => a - b);
    columns.push([key, values.map(value => groups.get(value))]);
  }
  return Object.fromEntries(columns);
}

// Only the decoder sees oracle choices. It never reads the numeric values.
function decode({ rows, complete, orders }, plan, shortcut) {
  if (!complete || !plan) return '?';
  if (!plan.rows.length) return 'NONE';
  if (!Object.hasOwn(orders, plan.orderBy)) return '?';
  const eligible = new Set(plan.rows);
  const key = i => rows[i - 1][plan.tieBreak];
  const groups = orders[plan.orderBy].map(group =>
    group.toSorted((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)),
  );
  if (plan.direction === 'desc' && shortcut !== 'reverse') groups.reverse();
  let ranked = groups.flat();
  if (plan.direction === 'desc' && shortcut === 'reverse') ranked.reverse();
  if (shortcut === 'truncate') ranked = ranked.slice(0, plan.limit);
  const selected = ranked.filter(i => eligible.has(i)).slice(0, plan.limit);
  return selected.map(i => rows[i - 1][plan.select]).join(',') || 'NONE';
}

export function orderReport(cases) {
  const counts = {
    cases: cases.length,
    rawBytes: 0,
    augmentedBytes: 0,
    orderedColumns: 0,
    answerable: 0,
    exact: 0,
    requiredHolds: 0,
    held: 0,
    reverseLosses: 0,
    truncateLosses: 0,
  };
  for (const { rows, complete, plan, expected } of cases) {
    const raw = { rows, complete };
    const view = { ...raw, orders: orders(rows) };
    counts.rawBytes += Buffer.byteLength(JSON.stringify(raw));
    counts.augmentedBytes += Buffer.byteLength(JSON.stringify(view));
    counts.orderedColumns += Object.keys(view.orders).length;
    const answer = decode(view, plan);
    if (expected === '?') {
      counts.requiredHolds++;
      if (answer === '?') counts.held++;
      continue;
    }
    counts.answerable++;
    if (answer !== expected) continue;
    counts.exact++;
    if (decode(view, plan, 'reverse') !== expected) counts.reverseLosses++;
    if (decode(view, plan, 'truncate') !== expected) counts.truncateLosses++;
  }
  return counts;
}
