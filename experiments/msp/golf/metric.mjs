import assert from 'node:assert/strict';

export function metric([tp, fp, fn]) {
  const n = tp + fp;
  const precision = n ? tp / n : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const z = 1.959963984540054;
  const lower = n
    ? (precision + (z * z) / (2 * n) - z * Math.sqrt((precision * (1 - precision) + (z * z) / (4 * n)) / n)) /
      (1 + (z * z) / n)
    : null;
  return { tp, fp, fn, precision, recall, lower };
}
const label = ['unit', 'quantity', 'minimum', 'maximum', 'range'];
const decoder = new TextDecoder('utf8', { fatal: true });
function key(x) {
  return x.flat().join(':');
}
export function verify(text, edges) {
  const buffer = Buffer.from(text);
  for (const [k, ...spans] of edges) {
    assert.ok(label.includes(k) && spans.length === 2);
    for (const [a, b] of spans) {
      assert(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b > a && b <= buffer.length);
      decoder.decode(buffer.subarray(a, b));
    }
    assert(spans[0][1] <= spans[1][0] || spans[0][0] >= spans[1][1]);
  }
}
export function score(rows, parse, details = true) {
  const byLanguage = {},
    byRelation = {},
    errors = [],
    total = [0, 0, 0];
  let exact = 0,
    emitting = 0;
  for (const [lang, text, gold, id] of rows) {
    const answers = new Map(gold.map(g => [key(g), g]));
    const found = parse(text);
    if (details) {
      verify(text, found);
      verify(text, gold);
      assert.deepEqual(found, parse(text));
    }
    const row = (byLanguage[lang] ??= [0, 0, 0]);
    function hit(k, i) {
      row[i]++;
      total[i]++;
      (byRelation[k] ??= [0, 0, 0])[i]++;
    }
    const fp = [];
    for (const f of found) {
      if (answers.delete(key(f))) hit(f[0], 0);
      else {
        hit(f[0], 1);
        fp.push(f);
      }
    }
    for (const [k] of answers.values()) hit(k, 2);
    if (!fp.length && !answers.size) exact++;
    if (found.length) emitting++;
    if (details && (fp.length || answers.size)) errors.push({ lang, id, fp, fn: [...answers.values()] });
  }
  if (!details) return metric(total);
  const present = g => Object.fromEntries(Object.entries(g).map(([k, t]) => [k, metric(t)]));
  return {
    sentences: rows.length,
    emitting,
    exact,
    total: metric(total),
    byLanguage: present(byLanguage),
    byRelation: present(byRelation),
    errors,
  };
}
