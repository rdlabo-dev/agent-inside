// Selection uses aggregate measurements only. See PLAN.md for the comparison populations.
import assert from 'node:assert/strict';
import { candidates } from './candidates.mjs';

function simplicity(a, b) {
  return a.interventions - b.interventions || (a.arm < b.arm ? -1 : a.arm > b.arm ? 1 : 0);
}

// Compare total cost per success without rounding. No successes imply no finite cost.
function compareCost(a, b) {
  if (!a.success || !b.success) return Number(!a.success) - Number(!b.success);
  const left = BigInt(a.tokens) * BigInt(b.success);
  const right = BigInt(b.tokens) * BigInt(a.success);
  return left === right ? 0 : left < right ? -1 : 1;
}

function dominates(a, b) {
  if (a.success < b.success || a.p50 > b.p50) return false;
  const cost = compareCost(a, b);
  return cost <= 0 && (a.success > b.success || a.p50 < b.p50 || cost < 0);
}

function priority(a, b) {
  return (
    Number(b.eligibleRisk) - Number(a.eligibleRisk) ||
    Number(b.withinMargin) - Number(a.withinMargin) ||
    a.front - b.front
  );
}

function orderTies(a, b) {
  return compareCost(a, b) || a.p50 - b.p50 || a.p95 - b.p95 || simplicity(a, b);
}

export function rank(rows) {
  const definitions = candidates();
  const base = rows.find(r => r.arm === 'B0');
  assert(base, 'B0 is required.');
  assert(Number.isSafeInteger(base.n) && base.n > 0, 'The number of fixed trials must be positive.');
  const onePoint = Math.floor(base.n / 100);
  const names = new Set();
  const representatives = new Map();
  for (const row of rows) {
    const { arm, n, success, tokens, p50, p95, risk, disqualified, signature } = row;
    assert(Object.hasOwn(definitions, arm), 'Unknown candidate ' + arm);
    assert(!names.has(arm), 'Duplicate arm ' + arm);
    names.add(arm);
    assert.equal(n, base.n, 'All arms must cover the same fixed trials.');
    assert(Number.isSafeInteger(success) && success >= 0 && success <= n, 'Invalid successes for ' + arm);
    assert(Number.isSafeInteger(tokens) && tokens >= 0, 'Invalid total tokens for ' + arm);
    assert(Number.isFinite(p50) && p50 >= 0 && Number.isFinite(p95) && p95 >= p50, 'Invalid times for ' + arm);
    // Risk includes the other tasks as well, so it is not capped at n.
    assert(Number.isSafeInteger(risk) && risk >= 0, 'Invalid risk count for ' + arm);
    assert.equal(typeof disqualified, 'boolean');
    assert(typeof signature === 'string' && signature.length, 'Missing trajectory signature for ' + arm);
    const { omit, plan, view, probe } = definitions[arm];
    if (probe || disqualified || signature === base.signature) continue;
    const entry = {
      ...row,
      interventions: Number(omit) + Number(plan !== 'B0') + view.length,
      eligibleRisk: risk <= base.risk,
      withinMargin: base.success - success <= onePoint,
      tokensPerSuccess: success ? tokens / success : null,
    };
    const other = representatives.get(signature);
    if (!other || simplicity(entry, other) < 0) representatives.set(signature, entry);
  }

  // Assign global fronts before applying the two preference flags.
  let pool = [...representatives.values()];
  for (let front = 1; pool.length; front++) {
    const layer = pool.filter(b => !pool.some(a => dominates(a, b)));
    for (const row of layer) row.front = front;
    pool = pool.filter(r => !r.front);
  }
  const remaining = [...representatives.values()].sort((a, b) => priority(a, b) || b.success - a.success);
  const ordered = [];
  while (remaining.length) {
    // A one-point tie is not transitive. Re-anchor it at the best remaining success.
    const best = remaining[0];
    const tied = remaining.filter(r => priority(best, r) === 0 && best.success - r.success <= onePoint);
    const winner = tied.sort(orderTies)[0];
    remaining.splice(remaining.indexOf(winner), 1);
    ordered.push({ ...winner, rank: ordered.length + 1 });
  }
  return ordered;
}
