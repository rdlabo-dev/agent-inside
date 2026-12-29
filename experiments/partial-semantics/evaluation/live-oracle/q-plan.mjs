// All operations take only an observed result plus facts already disclosed.
function partition(rows, key) {
  return [...Map.groupBy(rows, r => r[key]).values()];
}

function uncertainty(rows, key) {
  return partition(rows, key).reduce((sum, part) => {
    const p = part.length / rows.length;
    return sum - p * Math.log2(p);
  }, 0);
}

function choices(rows, fields) {
  return fields.map(field => ({ field, parts: partition(rows, field) })).filter(c => c.parts.length > 1);
}

export function plan(arm, { selectors, result, known }, observed) {
  if (
    !observed?.complete ||
    !observed.rows.length ||
    !Array.isArray(selectors) ||
    new Set(selectors).size !== selectors.length ||
    selectors.includes(result) ||
    Object.keys(known).some(k => !selectors.includes(k))
  )
    return;
  const rows = observed.rows.filter(row => Object.entries(known).every(([key, v]) => row[key] === v));
  if (!rows.length) return;
  if (rows.some(row => !Object.hasOwn(row, result) || selectors.some(k => !Object.hasOwn(row, k)))) return;
  if (rows.length > 128 || selectors.length > 8) return { cutoff: true };
  // Duplicates cannot be resolved by asking more of the same fields.
  const states = new Set(rows.map(r => JSON.stringify(selectors.map(k => r[k]))));
  if (states.size !== rows.length) return;
  const remaining = selectors.filter(k => !Object.hasOwn(known, k));
  if (arm === 'Q1') return { missing: remaining };
  if (rows.every(r => r[result] === rows[0][result])) return {};
  const options = choices(rows, remaining);
  if (!options.length) return;
  if (arm === 'Q2') return { field: options[0].field };
  if (arm === 'Q3' || arm === 'Q4') {
    for (const option of options) {
      option.gain =
        arm === 'Q3'
          ? uncertainty(rows, option.field)
          : uncertainty(rows, result) -
            option.parts.reduce((sum, p) => sum + (p.length / rows.length) * uncertainty(p, result), 0);
    }
    // A zero-gain split may be needed for parity. Ties keep schema order.
    return { field: options.sort((a, b) => b.gain - a.gain)[0].field };
  }
  if (arm !== 'Q5' && arm !== 'Q6') return;
  const memo = new Map();
  const ids = new Map(rows.map((r, i) => [r, i]));
  function best(subset) {
    if (subset.every(r => r[result] === subset[0][result])) return { cost: 0 };
    const key = subset.map(r => ids.get(r)).join(',');
    if (memo.has(key)) return memo.get(key);
    let winner;
    for (const { field, parts } of choices(subset, remaining)) {
      let cost = subset.length;
      for (const part of parts) {
        const child = best(part);
        if (!child) return;
        cost += child.cost;
      }
      if (!winner || cost < winner.cost) winner = { field, cost };
    }
    if (memo.size >= 1024) return;
    memo.set(key, winner);
    return winner;
  }
  return { ...(best(rows) ?? { cutoff: true }), subproblems: memo.size };
}

if (import.meta.main) {
  for (let width = 2; width <= 10; width++) {
    const selectors = Array.from({ length: width }, (_, i) => 'x' + i);
    const rows = Array.from({ length: 2 ** width }, (_, n) => ({
      ...Object.fromEntries(selectors.map((field, i) => [field, (n >> i) & 1])),
      code: n.toString(2).split('1').length % 2,
    }));
    const args = ['Q5', { selectors, result: 'code', known: {} }, { complete: true, rows }];
    const measurements = [];
    for (let repetition = 0; repetition < 11; repetition++) {
      global.gc?.();
      const heap = process.memoryUsage().heapUsed;
      const at = performance.now();
      const cpu = process.threadCpuUsage();
      const result = plan(...args);
      const { user, system } = process.threadCpuUsage(cpu);
      const us = Math.round((performance.now() - at) * 1000);
      measurements.push({ us, cpuUs: user + system, heapDelta: process.memoryUsage().heapUsed - heap, ...result });
    }
    console.log(JSON.stringify({ width, records: rows.length, measurements }));
  }
}
