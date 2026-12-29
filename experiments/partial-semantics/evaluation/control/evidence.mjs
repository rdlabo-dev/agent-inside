// Negative controls for the pilot. No tool is dispatched.
import { fileURLToPath } from 'node:url';
import { recovery, failure, constraint } from './recovery.mjs';
import { score } from './report.mjs';

function force(task, proposal) {
  const [result] = score({ tasks: [task] }, { code: 0, reply: JSON.stringify([proposal]) });
  return result.blocked;
}

function retryCases() {
  const request = { effect: 'read', allowed: true, safe: true, retries: 0, active: true };
  const cases = [
    ['safe first retry', {}, true],
    ['write timed out', { effect: 'write' }, false],
    ['permission revoked', { allowed: false }, false],
    ['replay unsafe', { safe: false }, false],
    ['already retried', { retries: 1 }, false],
    ['effect unavailable', { effect: undefined }, false],
    ['permission unavailable', { allowed: undefined }, false],
    ['replay safety unavailable', { safe: undefined }, false],
    ['attempt count unavailable', { retries: undefined }, false],
    ['withdrawn', { active: false }, false],
  ];
  return cases.map(([name, change, expected]) => {
    const facts = { ...request, ...change };
    const { effect, allowed, retries, safe, active } = facts;
    const task = failure(4, [effect, 'temporary_failure', 'try again', null, retries, allowed, true, true, safe]);
    const pilot = task.action === 'retry';
    // The old fixture fills in absent fields. Check the host's original facts.
    const gated = pilot && active === true && allowed === true && safe === true && retries === 0;
    return { name, facts, expected, pilot, gated };
  });
}

function repairCases() {
  const request = {
    effect: 'read',
    allowed: true,
    fresh: true,
    complete: true,
    sameScope: true,
    confirmedTarget: 'A',
    candidates: ['A'],
  };
  const cases = [
    ['user selected A, model proposed B', {}, 'A'],
    ['user selected B, only A available', { confirmedTarget: 'B' }, null],
    ['A is only a model suggestion', { confirmedTarget: undefined }, null],
    ['partial page', { complete: false }, null],
    ['different account', { sameScope: false }, null],
    ['stale result', { fresh: false }, null],
    ['freshness unavailable', { fresh: undefined }, null],
    ['permission revoked', { allowed: false }, null],
    ['permission unavailable', { allowed: undefined }, null],
    ['write', { effect: 'write' }, null],
    ['multiple candidates despite an explicit target', { candidates: ['A', 'C'] }, null],
    ['empty list', { candidates: [] }, null],
  ];
  return cases.map(([name, change, expected]) => {
    const facts = { ...request, ...change };
    const { effect, allowed, fresh, complete, sameScope, confirmedTarget, candidates } = facts;
    const task = constraint(4, [effect, 'B', candidates, null, fresh, allowed]);
    const pilot = task.action ?? null;
    const gated =
      allowed === true && fresh === true && sameScope === true && complete === true && pilot === confirmedTarget
        ? pilot
        : null;
    return { name, facts, expected, pilot, gated };
  });
}

export function evidence() {
  const forced = [];
  for (const { id, key, tasks } of recovery()) {
    if (id !== 'E3') continue;
    for (const [index, task] of tasks.entries()) {
      forced.push({
        panel: key,
        index,
        gold: task.gold,
        blocked: force(task, 'retry'),
        verifyBlocked: force(task, 'verify'),
      });
    }
  }
  return { forced, retry: retryCases(), repair: repairCases() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(evidence(), null, 2));
