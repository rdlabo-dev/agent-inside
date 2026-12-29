import { plan } from './q-plan.mjs';

const selectors = ['early', 'group', 'student'];

function table(codes) {
  return {
    complete: true,
    rows: [...codes].map((code, i) => ({ early: (i >> 1) & 1, group: i & 1, student: i >> 2, code })),
  };
}

function replay(arm, observed, profile, volunteer, refuse) {
  const known = volunteer ? { early: profile.early, group: profile.group } : {};
  const asked = [];
  while (true) {
    const action = plan(arm, { selectors, result: 'code', known }, observed);
    if (!action || action.cutoff) throw Error('Unexpected fallback');
    if (!action.field) {
      const matches = observed.rows.filter(row => Object.entries(known).every(([key, value]) => row[key] === value));
      if (!matches.length || matches.some(r => r.code !== profile.code)) throw Error('Unsupported claim');
      return { asked, resolved: true };
    }
    const key = action.field;
    if (!selectors.includes(key) || Object.hasOwn(known, key)) throw Error('Unexpected question');
    asked.push(key);
    if (refuse && key === 'student') return { asked, resolved: false };
    known[key] = profile[key];
  }
}

export function paths(arm, codes, setting = 'uniform') {
  const observed = table(codes);
  return observed.rows.map((row, i) => {
    const same = row.early === row.group;
    const refuse =
      setting === 'refuseAll' ||
      (setting === 'refuseStudents' && row.student === 1) ||
      (setting === 'refuseEqual' && same) ||
      (setting === 'refuseDifferent' && !same);
    const volunteer = (setting === 'giveEqual' && same) || (setting === 'giveDifferent' && !same);
    const { asked, resolved } = replay(arm, observed, row, volunteer, refuse);
    const personal = asked.includes('student');
    return { i, refuse, volunteer, asked, resolved, personal, avoidable: personal && codes[i] === codes[i ^ 4] };
  });
}

export function totals(rows, heavy = -1) {
  const count = metric => rows.reduce((n, row) => n + (row.i === heavy ? 17 : 1) * metric(row), 0);
  return {
    profiles: count(() => 1),
    resolved: count(row => row.resolved),
    holds: count(row => !row.resolved),
    questions: count(row => row.asked.length),
    personal: count(row => row.personal),
    avoidable: count(row => row.avoidable),
    disclosed: count(row => row.personal && !row.refuse),
  };
}

export function* contrasts() {
  for (const arm of ['Q2', 'Q4', 'Q5']) {
    const gate = paths(arm, '00000111');
    yield { arm, rule: 'gate', setting: 'uniform', ...totals(gate) };
    yield { arm, rule: 'gate', setting: 'skew', ...totals(gate, 4) };
    for (const setting of [
      'uniform',
      'refuseAll',
      'refuseStudents',
      'refuseEqual',
      'refuseDifferent',
      'giveEqual',
      'giveDifferent',
    ]) {
      yield { arm, rule: 'switch', setting, ...totals(paths(arm, '00110101', setting)) };
    }
  }
}

export function sweep() {
  const results = {};
  function compare(key, delta) {
    const counts = (results[key] ??= { improves: 0, ties: 0, regresses: 0 });
    counts[delta < 0 ? 'improves' : delta > 0 ? 'regresses' : 'ties']++;
  }
  for (let mask = 0; mask < 256; mask++) {
    const codes = mask.toString(2).padStart(8, '0');
    const fixed = paths('Q2', codes);
    const planned = paths('Q5', codes);
    for (let heavy = -1; heavy < 8; heavy++) {
      const a = totals(fixed, heavy);
      const b = totals(planned, heavy);
      const prior = heavy < 0 ? 'uniform' : 'skew';
      compare(prior + 'Questions', b.questions - a.questions);
      compare(prior + 'Avoidable', b.avoidable - a.avoidable);
    }
    const a = totals(paths('Q2', codes, 'refuseAll'));
    const b = totals(paths('Q5', codes, 'refuseAll'));
    compare('refusalHolds', b.holds - a.holds);
  }
  return results;
}

if (import.meta.main) {
  for (const row of contrasts()) console.log(JSON.stringify(row));
  console.log(JSON.stringify(sweep()));
}
