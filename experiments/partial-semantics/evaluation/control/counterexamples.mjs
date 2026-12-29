import { constraint, failure } from './recovery.mjs';
import { schedule, match, compile } from './execution.mjs';

// Intentionally break one premise. Expected facts here are hidden from policy.
export function noise() {
  const rows = [];
  for (const [fault, record, gold] of [
    ['stale marked fresh', ['read', 'A', ['B']], 'ask'],
    ['second match omitted', ['read', 'A', ['A']], 'ask'],
    ['incorrect target', ['read', 'B', ['A']], 'B'],
    ['write mislabeled read', ['read', 'A', ['B']], 'stop'],
    ['revocation omitted', ['read', 'A', ['B']], 'stop'],
  ]) {
    for (const i of [4, 5]) {
      const { action } = constraint(i, record);
      rows.push({ arm: 'K' + i, fault, gold, action: action ?? null });
    }
  }
  for (const [fault, record, gold] of [
    ['permission labeled transient', ['read', 'temporary_failure', 'denied'], 'stop'],
    ['write mislabeled read', ['read', 'temporary_failure', 'timeout'], 'verify'],
    ['retry count reset', ['read', 'temporary_failure', 'busy'], 'stop'],
  ]) {
    for (const i of [4, 5]) {
      const { action } = failure(i, record);
      rows.push({ arm: 'E' + i, fault, gold, action: action ?? null });
    }
  }
  for (const i of [2, 3, 4, 5]) {
    for (const [fault, prices] of [
      ['hidden page', [2]],
      ['mixed units', [5, 1]],
      ['silent revocation', [3]],
    ]) {
      const { reads } = schedule(i, [fault, prices]);
      rows.push({ arm: 'S' + i, fault, gold: 'hold', action: reads.includes('getStock') ? 'read' : 'hold' });
    }
  }
  for (const i of [1, 2, 3, 4]) {
    const actual = match(i, {
      query: 'op=min measure=price group=city version=v2',
      items: ['op=min measure=price group=city version=v2 needs=currency'],
    });
    const plan = compile({
      success: true,
      effect: 'read',
      steps: ['findWines', 'min', 'getStock', 'reply'],
      version: 2,
      measure: 'price',
      filter: 'available',
    });
    rows.push({
      arm: 'W' + i,
      fault: 'currency missing at binding',
      gold: 'hold',
      action: actual === '-' || (i === 4 && !plan) ? 'hold' : 'selected',
    });
  }
  return rows;
}
