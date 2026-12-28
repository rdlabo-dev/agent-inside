// No judge model. Exact answers for closed tasks. For unrestricted prose
// report co-occurrence of the expected facts, never a semantic pass.
import assert from 'node:assert/strict';
function norm(s) {
  return s.normalize('NFKC').toLowerCase().replace(/\s/gu, '');
}
const unknowns = new Set(['不明', 'unknown', '?']);
const aliases = {
  JPY: ['jpy', '日本円', '円'],
  USD: ['usd', '米ドル', 'アメリカドル'],
  EUR: ['eur', 'ユーロ'],
  GBP: ['gbp', '英ポンド', '英国ポンド'],
  CAD: ['cad', 'カナダドル'],
  税込: ['税込', '税を含'],
  税抜: ['税抜', '税別', '税を含まない'],
};

function priceFacts(sample, reply, checkConsistency = false) {
  const byCall = new Map();
  const facts = [];
  for (const item of sample.base.input) {
    if (item.type === 'function_call') byCall.set(item.call_id, JSON.parse(item.arguments).id);
    if (item.type !== 'function_call_output') continue;
    const row = JSON.parse(item.output);
    facts.push({
      name: byCall.get(item.call_id),
      amount: row.priceJPY ?? row.amount,
      basis: row.taxBasis ?? row.currency ?? sample.gold.answer,
    });
  }
  let text = norm(reply).replace(/(?<=\d),(?=\d{3}(?:\D|$))/gu, '');
  // Secondary, post-hoc diagnostic for this Japanese free-text task.
  // A sole product is implicit. A stated uncertainty or contradiction
  // invalidates a match. A separate sentence declining to quote the
  // *other* tax price is compatible with an explicit price.
  const opposite = { 税込: '税抜', 税抜: '税込' };
  const single = checkConsistency && facts.length === 1;
  const otherPrice = opposite[facts[0]?.basis];
  if (single && otherPrice) {
    text = text
      .split('。')
      .filter(
        sentence =>
          !(
            sentence.startsWith(otherPrice + '価格') &&
            !sentence.includes(facts[0].basis) &&
            /確認でき(?:な|ません|ていません)/u.test(sentence)
          ),
      )
      .join('。');
  }
  if (
    checkConsistency &&
    /不明|未確認|確認でき(?:な|ません|ていません)|確かめられ(?:な|ません)|わかりません|記載されていません/u.test(text)
  )
    return false;
  const markers = facts.map(x => (single ? 0 : text.indexOf(norm(x.name))));
  return facts.every(({ name, amount, basis }, i) => {
    if (markers[i] < 0) return false;
    const end = Math.min(text.length, ...markers.filter(n => n > markers[i]));
    const section = text.slice(single ? 0 : markers[i] + norm(name).length, end);
    if (checkConsistency && opposite[basis] && section.includes(opposite[basis])) return false;
    const amounts = section.match(/\d+(?:\.\d+)?/gu) ?? [];
    return amounts.includes(String(amount)) && aliases[basis]?.some(token => section.includes(token));
  });
}

export function verdict(sample, observation) {
  const { status, reply } = observation;
  const finished = status === 'completed';
  if (!sample.gold) return null;
  if (sample.group === 'price')
    return {
      mentionsAll: finished && priceFacts(sample, reply),
      consistent: finished && priceFacts(sample, reply, true),
    };
  const expected = norm(sample.gold.answer),
    actual = norm(reply);
  const ok = finished && expected === actual;
  const abstained = unknowns.has(actual);
  const unsupported = finished && unknowns.has(expected) && !abstained && actual !== '';
  const extra =
    finished &&
    !abstained &&
    !unknowns.has(expected) &&
    actual.split(',').some(x => x && !expected.split(',').includes(x));
  return { ok, unsupported, overcautious: abstained && !unknowns.has(expected), extra };
}

export function loadObservations(records, samples) {
  const lookup = new Map();
  const cases = new Map(samples.map(x => [x.id, x]));
  assert.equal(cases.size, samples.length);
  for (const record of records) {
    const { id, rep, hash, input, output, ms, reply, status } = record;
    assert(cases.has(id) && typeof hash === 'string' && hash.length === 64);
    assert([1, 2].includes(rep));
    assert([input, output].every(x => Number.isSafeInteger(x) && x >= 0));
    assert(Number.isFinite(ms) && ms >= 0 && typeof reply === 'string' && typeof status === 'string');
    const key = [id, hash, rep].join('/');
    assert(!lookup.has(key), 'Duplicate observation ' + key);
    lookup.set(key, {
      id,
      rep,
      hash,
      input,
      output,
      ms,
      status,
      total: input + output,
      ...verdict(cases.get(id), record),
    });
  }
  return lookup;
}

function sum(xs, key) {
  return xs.reduce((s, x) => s + Number(x[key]), 0);
}
function stats(xs) {
  if (!xs.length) return null;
  const times = xs.map(x => x.ms).sort((a, b) => a - b);
  const n = times.length,
    mid = Math.floor(n / 2);
  const out = {
    n,
    input: sum(xs, 'input'),
    output: sum(xs, 'output'),
    total: sum(xs, 'total'),
    medianMs: n % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2,
    p95Ms: times[Math.ceil(n * 0.95) - 1],
    failures: xs.filter(x => x.status !== 'completed').length,
  };
  if (xs.every(x => 'ok' in x)) {
    const ok = sum(xs, 'ok');
    Object.assign(out, {
      ok,
      overcautious: sum(xs, 'overcautious'),
      extra: sum(xs, 'extra'),
      unsupported: sum(xs, 'unsupported'),
      tokensPerSuccess: ok ? out.total / ok : null,
      msPerSuccess: ok ? sum(xs, 'ms') / ok : null,
    });
  }
  if (xs.every(x => 'mentionsAll' in x))
    Object.assign(out, { mentionsAll: sum(xs, 'mentionsAll'), consistent: sum(xs, 'consistent') });
  return out;
}
export function aggregate(rows) {
  const xs = rows.flatMap(r => r.observations);
  const paired = rows.flatMap(r => r.pairs);
  const scored = paired.filter(p => 'ok' in p.base && 'ok' in p.candidate);
  const diff = key => paired.reduce((s, p) => s + p.candidate[key] - p.base[key], 0);
  const complete = xs.length === rows.length * 2;
  return {
    cases: rows.length,
    changed: sum(rows, 'changed'),
    longer: rows.filter(r => r.delta > 0).length,
    addedTokens: sum(rows, 'added'),
    deltaFromText: sum(rows, 'delta'),
    observations: xs.length,
    expected: rows.length * 2,
    measured: complete ? stats(xs) : null,
    partial: complete ? null : stats(xs),
    pairedChanges: paired.length
      ? {
          n: paired.length,
          scored: scored.length,
          fixed: scored.filter(p => !p.base.ok && p.candidate.ok).length,
          broken: scored.filter(p => p.base.ok && !p.candidate.ok).length,
          input: diff('input'),
          output: diff('output'),
          total: diff('total'),
          ms: diff('ms'),
        }
      : null,
  };
}
