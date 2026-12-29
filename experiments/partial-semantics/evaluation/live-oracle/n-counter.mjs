// Compare both worlds under the same question. Never expose either answer key to the renderer.
import { cases, compute, render } from './n-cases.mjs';

const arms = ['N0', 'N2', 'N4', 'N5', 'N6', 'N7', 'N8', 'Ncalc'];
const fields = ['subject', 'property', 'value'];
function row(subject, property, value) {
  return { subject, property, value };
}
function name(id, value) {
  return row(id, 'name', value);
}
function fact(property, value) {
  return row('@4', property, value);
}

const delimiters = {
  en: [' is ', '.\nFor ', ', the '],
  ja: ['は', 'です。\n', 'の'],
  es: [' es ', '.\nPara ', ', el dato de '],
  zh: ['为', '。\n', '的'],
};

// These probes deliberately exceed the original closed vocabulary. Distinguish
// fields containing markup from missing semantic annotations and identity policy.
function* extended(lang) {
  function pair(scope, kind, question, predicates, left, right) {
    return { scope, kind, question, lang, oracle: { fields, name: 'name', target: 'Aster', predicates }, left, right };
  }
  const [join, end, prefix] = delimiters[lang];
  const target = name('@4', 'Aster');
  const ask = 'Return the exact tag for Aster, or ? if missing or conflicting.';
  for (const [kind, separator] of [
    ['phrase-lines', '\n@4 tag '],
    ['alias-lines', end + '@4' + prefix + 'tag' + join],
    ['resolved-lines', end + 'Aster' + prefix + 'tag' + join],
  ]) {
    const literal = 'red' + separator + 'blue';
    yield pair(
      'free-text',
      kind,
      ask,
      ['tag'],
      { records: [target, fact('tag', literal)], gold: literal },
      { records: [target, fact('tag', 'red'), fact('tag', 'blue')], gold: '?' },
    );
  }
  for (const [kind, separator] of [
    ['phrase-fields', ' '],
    ['sentence-fields', join],
  ]) {
    const literal = 'red' + separator + 'blue';
    yield pair(
      'free-text',
      kind,
      ask,
      ['tag'],
      { records: [target, fact('tag', literal)], gold: literal },
      { records: [target, fact('tag' + separator + 'red', 'blue')], gold: '?' },
    );
  }

  const owner = id => [target, name('@7', id), fact('tag', 'red'), row('@7', 'tag', 'blue')];
  yield pair(
    'identity',
    'same-name',
    ask,
    ['tag'],
    { records: owner('Pico'), gold: 'red' },
    { records: owner('Aster'), gold: '?' },
  );
  yield pair(
    'identity',
    'normalized-name',
    'Match names under NFKC. ' + ask,
    ['tag'],
    { records: owner('Pico'), gold: 'red' },
    { records: owner('Ａster'), gold: '?' },
  );

  for (const [kind, question, p, v, q, match, mismatch] of [
    [
      'date',
      'When does Aster depart on 2026-05-05? Return HH:MM or ?.',
      'departure',
      '09:00',
      'day',
      '2026-05-05',
      '2026-05-06',
    ],
    [
      'unit',
      'What is the Aster price in USD? Return digits or ? without conversion.',
      'amount',
      '25',
      'currency',
      'USD',
      'EUR',
    ],
    [
      'certainty',
      'How many minutes are confirmed for Aster? Return digits or ?.',
      'minutes',
      '50',
      'basis',
      'confirmed',
      'estimated',
    ],
  ]) {
    const records = flag => [target, fact(p, v), fact(q, flag)];
    for (const complete of [true, false]) {
      yield pair(
        complete ? 'complete' : 'omitted',
        kind,
        question,
        complete ? [p, q] : [p],
        { records: records(match), gold: v },
        { records: records(mismatch), gold: '?' },
      );
    }
  }
}

export function* pairs() {
  for (const split of ['dev', 'confirm']) {
    const groups = Map.groupBy(cases(split), c => c.lang + '/' + c.structure);
    for (const group of groups.values()) {
      const [a, b] = group;
      if (!b || a.question !== b.question) continue;
      yield {
        scope: split,
        kind: a.structure,
        lang: a.lang,
        question: a.question,
        oracle: a.oracle,
        left: { records: a.store.X, gold: a.gold.first },
        right: { records: b.store.X, gold: b.gold.first },
      };
    }
  }
  for (const lang of Object.keys(delimiters)) yield* extended(lang);
}

export function evaluate(pair, arm) {
  const { oracle, lang, left, right } = pair;
  function show({ records }) {
    const text = render(arm, oracle, lang, records);
    return { fallback: text === undefined, text: text ?? render('N0', oracle, lang, records) };
  }
  const a = show(left),
    b = show(right);
  return { collision: a.text === b.text, fallbacks: Number(a.fallback) + Number(b.fallback), a, b };
}

export function* conversions() {
  const { oracle, store } = cases('dev').find(c => c.structure === 'conversion');
  for (let grams = 1; grams <= 10000; grams++) {
    const value = Math.floor(grams / 1000) + '.' + String(grams % 1000).padStart(3, '0') + ' kg';
    const records = [...store.X.slice(0, -1), { ...store.X.at(-1), value }];
    yield { value, expected: String(grams), actual: compute(oracle, records) };
  }
}

export function summarize() {
  const counts = {};
  const calculations = {};
  for (const pair of pairs()) {
    const group = (counts[pair.scope] ??= { pairs: 0 });
    group.pairs++;
    const metrics = (calculations[pair.scope] ??= { correct: 0, hold: 0, miss: 0, unsupported: 0, wrong: 0 });
    for (const { records, gold } of [pair.left, pair.right]) {
      const result = compute(pair.oracle, records);
      if (result === undefined) metrics[gold === '?' ? 'hold' : 'miss']++;
      else if (result === gold) metrics.correct++;
      else metrics[gold === '?' ? 'unsupported' : 'wrong']++;
    }
    for (const arm of arms) {
      const result = evaluate(pair, arm);
      group[arm] = (group[arm] ?? 0) + Number(result.collision);
    }
  }
  const grid = [...conversions()];
  const failures = grid.filter(r => r.actual !== r.expected);
  return {
    collisions: counts,
    calculations,
    conversion: { cases: grid.length, failed: failures.length, first: failures[0] },
  };
}

if (import.meta.main) {
  if (process.argv[2] === 'audit') {
    for (const pair of pairs())
      for (const arm of arms) {
        const computed =
          arm === 'Ncalc' ? [pair.left, pair.right].map(w => compute(pair.oracle, w.records)) : undefined;
        console.log(JSON.stringify({ pair, arm, ...evaluate(pair, arm), computed }));
      }
    for (const conversion of conversions()) console.log(JSON.stringify({ conversion }));
  } else console.log(JSON.stringify(summarize(), null, 2));
}
