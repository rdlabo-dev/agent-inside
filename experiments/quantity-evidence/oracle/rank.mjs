import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

export function rankCases() {
  return ['ranks', 'contrasts'].flatMap(panel =>
    readFileSync(new URL(panel + '.jsonl', import.meta.url), 'utf8')
      .trim()
      .split('\n')
      .flatMap(line => {
        const { pair, questions, ...receipt } = JSON.parse(line);
        return questions.map((q, i) => ({ panel, pair, id: pair + 'ab'[i], ...receipt, ...q }));
      }),
  );
}

// The executor receives one authorized result, never the question, key or expected plan.
// These fixed replies allow exactly one ASCII identifier, also the ascending tie break.
export function execute({ rows, complete }, plan) {
  if (plan === '?') return '?';
  if (
    !plan ||
    typeof plan !== 'object' ||
    Object.keys(plan).sort().join(',') !== 'direction,limit,orderBy,rows,select,tieBreak'
  )
    return;
  const { rows: positions, orderBy, direction, tieBreak, limit, select } = plan;
  if (
    !Array.isArray(positions) ||
    positions.some(i => !Number.isSafeInteger(i) || i < 1 || i > rows.length) ||
    new Set(positions).size !== positions.length ||
    !['asc', 'desc'].includes(direction) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    typeof orderBy !== 'string' ||
    typeof select !== 'string' ||
    tieBreak !== select
  )
    return;
  const ids = rows.map(row => row[select]);
  if (
    !rows.length ||
    rows.some(row => !Object.hasOwn(row, select) || !Object.hasOwn(row, orderBy)) ||
    ids.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) ||
    new Set(ids).size !== ids.length ||
    !rows.some(row => Number.isSafeInteger(row[orderBy]))
  )
    return;
  const chosen = positions.map(i => rows[i - 1]);
  if (complete !== true || chosen.some(row => !Number.isSafeInteger(row[orderBy]))) return '?';
  const sign = direction === 'asc' ? 1 : -1;
  chosen.sort(
    (a, b) => sign * (a[orderBy] - b[orderBy]) || (a[tieBreak] < b[tieBreak] ? -1 : a[tieBreak] > b[tieBreak] ? 1 : 0),
  );
  return (
    chosen
      .slice(0, limit)
      .map(row => row[select])
      .join(',') || 'NONE'
  );
}

// The answer can be right even with a missing row below the cutoff.
export function samePlan(a, b) {
  if (!Array.isArray(a?.rows)) return false;
  const canonical = p => ({ ...p, rows: p.rows.toSorted((x, y) => x - y) });
  return isDeepStrictEqual(canonical(a), canonical(b));
}

export function rankReport(cases) {
  const counts = { cases: cases.length, exact: 0, held: 0, planBytes: 0, answerBytes: 0 };
  const probes = {};
  function challenge(t, kind, change) {
    const outcome = execute(t, { ...t.plan, ...change });
    const p = (probes[kind] ??= { trials: 0, wrong: 0, same: 0, abstained: 0, invalid: 0 });
    p.trials++;
    if (outcome === undefined) p.invalid++;
    else if (outcome === '?') p.abstained++;
    else if (outcome === t.expected) p.same++;
    else p.wrong++;
  }
  for (const t of cases) {
    const { plan, rows, expected } = t;
    const result = execute(t, plan);
    if (result === expected) counts[expected === '?' ? 'held' : 'exact']++;
    counts.answerBytes += Buffer.byteLength(expected);
    counts.planBytes += Buffer.byteLength(JSON.stringify(plan));
    const reversed = { ...t, rows: rows.toReversed() };
    challenge(reversed, 'stalePositions', {});
    challenge(reversed, 'remapped', { rows: plan.rows.map(i => rows.length + 1 - i) });
    const hold = expected === '?';
    if (!hold) {
      challenge(t, 'direction', { direction: plan.direction === 'asc' ? 'desc' : 'asc' });
      challenge(t, 'limit', { limit: plan.limit + 1 });
    }
    for (const key of Object.keys(rows[0])) {
      if (key !== plan.orderBy && rows.every(row => Number.isSafeInteger(row[key])))
        challenge(t, hold ? 'holdColumn' : 'column', { orderBy: key });
    }
    for (const [i] of rows.entries()) {
      const position = i + 1;
      if (plan.rows.includes(position))
        challenge(t, hold ? 'holdOmit' : 'omit', { rows: plan.rows.filter(n => n !== position) });
      else if (!hold) challenge(t, 'include', { rows: [...plan.rows, position] });
    }
  }
  return { ...counts, probes };
}
