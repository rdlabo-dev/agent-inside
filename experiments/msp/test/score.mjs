import assert from 'node:assert/strict';
import { parse, rows, verify } from './shared.mjs';

const controlled = [];
for (const [lang, frog, animal, unit, lo, hi, umbrella, object, ticket, pass, ref] of rows('languages')) {
  function add(text, ...facts) {
    controlled.push([lang, text, facts]);
  }
  function noun(text, head, clf) {
    const n = text.match(/\p{Nd}+/u)[0];
    const facts = [['quantity', n, head]];
    if (clf && clf !== '-') facts.push(['unit', n, clf]);
    add(text, ...facts);
  }
  noun(frog, animal, unit);
  noun(umbrella, object, { ja: '本', zh: '把', ko: '개', th: 'คัน', vi: 'chiếc', bn: 'টি' }[lang]);
  noun(ticket, pass, { ja: '枚', zh: '张', ko: '장', th: 'ใบ', bn: 'টি' }[lang]);
  const digits = frog.match(/\p{Nd}+/u)[0];
  for (const [rel, marker] of [
    ['minimum', lo],
    ['maximum', hi],
  ]) {
    const suffix = ['ja', 'ko', 'ar'].includes(lang);
    const space = ['ja', 'zh', 'th'].includes(lang) ? '' : ' ';
    add(suffix ? digits + space + marker : marker + space + digits, [rel, digits, marker]);
  }
  add(digits + ' kg', ['unit', digits, 'kg']);
  add('≥' + digits, ['minimum', digits, '≥']);
  add('≤' + digits, ['maximum', digits, '≤']);
  add('5〜' + digits, ['range', '5', digits]);
  add(ref);
  add(digits);
  add('「' + frog + '」');
  add('v1.2.' + digits + ' kg');
}
const challenge = rows('challenge').map(([lang, text, labels]) => [
  lang,
  text,
  labels === '-' ? [] : labels.split(' ').map(edge => edge.replaceAll('_', ' ').split(':')),
]);

function locate(text, term, after) {
  // Labels use the first exact source occurrence. Digit terms must be whole runs.
  const pos =
    after !== undefined && text.startsWith(term, after)
      ? after
      : /^\p{Nd}+$/u.test(term)
        ? [...text.matchAll(/\p{Nd}+/gu)].find(m => m[0] === term)?.index
        : text.indexOf(term);
  assert.ok(pos >= 0, text + ' missing ' + term);
  const a = Buffer.byteLength(text.slice(0, pos));
  return [a, a + Buffer.byteLength(term)];
}

function metrics(total) {
  const [tp, fp, fn] = total;
  return { tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
}

function summarize(cases) {
  const byLanguage = {},
    byRelation = {},
    total = [0, 0, 0],
    errors = [];
  let exact = 0,
    nodes = 0;
  for (const [lang, text, facts] of cases) {
    const graph = parse(text);
    const parts = verify(text, graph);
    assert.deepEqual(parse(text), graph);
    nodes += graph.nodes.length;
    const expected = new Map(
      facts.map(([label, from, to]) => [
        JSON.stringify([
          label,
          locate(text, from),
          locate(text, to, label === 'unit' ? text.indexOf(from) + from.length : undefined),
        ]),
        [label, from, to],
      ]),
    );
    assert.equal(expected.size, facts.length);
    const extra = [];
    function count(rel, i) {
      (byLanguage[lang] ??= [0, 0, 0])[i]++;
      (byRelation[rel] ??= [0, 0, 0])[i]++;
      total[i]++;
    }
    byLanguage[lang] ??= [0, 0, 0];
    for (const { relation, from, to } of graph.edges) {
      const key = JSON.stringify([relation, graph.nodes[from].span, graph.nodes[to].span]);
      if (expected.delete(key)) count(relation, 0);
      else {
        count(relation, 1);
        extra.push([relation, parts[from], parts[to]]);
      }
    }
    for (const [rel] of expected.values()) count(rel, 2);
    if (extra.length || expected.size) errors.push({ lang, text, extra, missing: [...expected.values()] });
    else exact++;
  }
  const scores = grouped => Object.fromEntries(Object.entries(grouped).map(([k, v]) => [k, metrics(v)]));
  return {
    cases: cases.length,
    nodes,
    exact,
    total: metrics(total),
    byLanguage: scores(byLanguage),
    byRelation: scores(byRelation),
    errors,
  };
}
const all = [...controlled, ...challenge];
const unique = new Map();
for (const row of all) {
  if (unique.has(row[1])) assert.deepEqual(row[2], unique.get(row[1])[2]);
  else unique.set(row[1], row);
}
console.log(
  JSON.stringify(
    {
      controlled: summarize(controlled),
      challenge: summarize(challenge),
      combined: summarize(all),
      unique: summarize([...unique.values()]),
    },
    null,
    2,
  ),
);
