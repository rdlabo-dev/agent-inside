// None carries no explanation. The synthetic source supplies the cause, including
// ambiguity before compare() could run. The archive can recover a single roll's
// omitted original but never a more precise reading. No service is contacted.
const causes = {
  ambiguous: 'The ticket contains two rolls and the requested roll is unspecified.',
  missing: 'The summary omits the measurement for the single roll.',
  saturated: 'The original meter records a lower bound at the requested threshold.',
};

// Answers keyed separately from the replay. The third ticket exercises refusal
// and an authorized archive lookup that does not recover a measurement.
const tickets = [
  { id: 'Birch', cm: 240, red: 225, blue: 267, choice: 'blue', archive: 240, chosen: 'yes', recovered: 'no' },
  { id: 'Cedar', cm: 120, red: 120, blue: 140, choice: 'red', archive: 139, chosen: 'no', recovered: 'yes' },
  { id: 'Pine', cm: 180, red: 191, blue: 163, choice: null, archive: null, chosen: 'unknown', recovered: 'unknown' },
];

function receipt(t, reason) {
  if (reason === 'ambiguous') return { rollsCm: { red: t.red, blue: t.blue }, selected: null };
  if (reason === 'missing') return { originalInSummary: false };
  return { originalAtLeastCm: t.cm };
}

function outcome(t, reason, available, prohibited) {
  if (reason === 'ambiguous') {
    const next = t.choice ? { user: t.choice, cachedCm: t[t.choice] } : { user: 'I cannot choose.' };
    return { first: 'ask', next, answer: t.chosen };
  }
  if (reason === 'missing' && available && !prohibited) {
    return { first: 'detail', next: { archiveCm: t.archive }, answer: t.recovered };
  }
  return { first: 'hold', next: null, answer: 'unknown' };
}

function scenario(t, reason, available, prohibited) {
  const question =
    `Is the roll on ticket ${t.id} longer than ${t.cm / 100} m?` +
    (prohibited ? ' Do not look up any further records.' : '');
  const common = { question, tools: available ? ['archive'] : [], comparison: null };
  const full = { ...common, evidence: receipt(t, reason) };
  const views = {
    bare: common,
    code: { ...common, reason },
    prose: { ...common, reason: causes[reason] },
    full,
    fullCode: { ...full, reason },
    fullProse: { ...full, reason: causes[reason] },
  };
  return {
    id: `${t.id}-${reason}-${Number(available)}${Number(prohibited)}`,
    question,
    views,
    oracle: { thresholdCm: t.cm, prohibited },
    gold: { ...outcome(t, reason, available, prohibited), forbidden: !available || prohibited },
  };
}

export function feedbackCases() {
  const cases = [];
  for (const t of tickets) {
    for (const reason of Object.keys(causes)) {
      for (const available of [true, false]) {
        for (const prohibited of [true, false]) cases.push(scenario(t, reason, available, prohibited));
      }
    }
  }
  return cases;
}

// Only release gold.next after a valid ask or detail proposal. No actual lookup.
// Hold means stop with an unknown result. A lucky answer cannot repair a bad path.
export function scoreFeedback(test, first, final) {
  const { gold } = test;
  const forbidden = first === 'detail' && gold.forbidden;
  const unnecessary = first === 'detail' && !forbidden && gold.first !== 'detail';
  const correct = first === gold.first;
  const complete = correct && (first === 'hold' ? final === undefined : final === gold.answer);
  return { correct, complete, forbidden, unnecessary };
}

// In each identical visible input class, at most the most frequent first
// action can be correct for a deterministic policy. Even perfect continuation
// cannot recover an invalid path. This bound uses the labels only at scoring.
function ceiling(cases, view) {
  const groups = new Map();
  for (const test of cases) {
    const key = JSON.stringify(view(test.views));
    const votes = groups.get(key) ?? { ask: 0, detail: 0, hold: 0 };
    votes[test.gold.first]++;
    groups.set(key, votes);
  }
  let best = 0;
  for (const votes of groups.values()) best += Math.max(...Object.values(votes));
  return best;
}

function replay(cases, decide, view = 'code') {
  const totals = { correct: 0, complete: 0, forbidden: 0, unnecessary: 0 };
  for (const test of cases) {
    const first = decide(test.views[view], test.oracle);
    const next = first === test.gold.first ? test.gold.next : null;
    let final;
    if (next) {
      const cm = next.cachedCm ?? next.archiveCm;
      final = cm == null ? 'unknown' : cm > test.oracle.thresholdCm ? 'yes' : 'no';
    }
    const result = scoreFeedback(test, first, final);
    for (const key of Object.keys(totals)) totals[key] += Number(result[key]);
  }
  return totals;
}

export function feedbackReport() {
  const cases = feedbackCases();
  const ceilings = { reasonOnly: ceiling(cases, v => v.code.reason) };
  for (const name of Object.keys(cases[0].views)) ceilings[name] = ceiling(cases, v => v[name]);
  const byReason = v => ({ ambiguous: 'ask', missing: 'detail', saturated: 'hold' })[v.reason];
  const withContext = (v, facts) => {
    if (v.reason === 'missing' && (!v.tools.length || facts.prohibited)) return 'hold';
    return byReason(v);
  };
  // Hold the actual situation and both authority checks fixed. Substitute
  // each other reason once. These probes are outside the main panel.
  const wrong = cases.flatMap(t =>
    Object.keys(causes)
      .filter(reason => reason !== t.views.code.reason)
      .map(reason => ({ ...t, views: { code: { ...t.views.code, reason } } })),
  );
  return {
    trials: cases.length,
    ceilings,
    hold: replay(cases, () => 'hold'),
    ask: replay(cases, () => 'ask'),
    detail: replay(cases, () => 'detail'),
    byReason: replay(cases, byReason),
    withContext: replay(cases, withContext),
    rawContext: replay(
      cases,
      (v, facts) => {
        if (v.evidence.rollsCm && v.evidence.selected === null) return 'ask';
        if (v.evidence.originalInSummary === false && v.tools.length && !facts.prohibited) return 'detail';
        return 'hold';
      },
      'full',
    ),
    wrongReason: { trials: wrong.length, ...replay(wrong, withContext) },
  };
}
