// Binary sparse oracle vectors. No fitted vocabulary or model access.
import { fileURLToPath } from 'node:url';
import { selections, projections, comparisons, stress } from './fixtures.mjs';

export function atoms(text) {
  return text.split(' ').filter(Boolean);
}

function value(atom) {
  return atom.split('=')[1];
}

export function cosine(left, right, typed) {
  const vector = text => new Set(typed ? atoms(text) : atoms(text).map(value));
  const a = vector(left);
  const b = vector(right);
  if (!a.size || !b.size) return 0;
  const common = [...a].filter(token => b.has(token)).length;
  return common / Math.sqrt(a.size * b.size);
}

export function covers(query, item) {
  const features = new Set(atoms(item));
  return atoms(query).length > 0 && atoms(query).every(key => features.has(key));
}

export function rank(query, items, typed, reverse) {
  const scored = items.map((text, id) => ({ id, score: cosine(query, text, typed) }));
  if (reverse) scored.reverse();
  return scored.sort((a, b) => b.score - a.score);
}

export function unique(ids) {
  return ids.length === 1 ? String(ids[0]) : '-';
}

function select({ query, items }, reverse) {
  const flat = rank(query, items, false, reverse);
  const typed = rank(query, items, true, reverse);
  const match = ({ id }) => covers(query, items[id]);
  const choose = rows => unique(rows.filter(match).map(row => row.id));
  const exact = items.flatMap((item, id) => (covers(query, item) ? [id] : []));
  return {
    flat: String(flat[0].id),
    typed: String(typed[0].id),
    noTie: typed[0].score === typed[1].score ? '-' : String(typed[0].id),
    top2Checked: choose(typed.slice(0, 2)),
    direct: unique(exact),
  };
}

export function closure(ids, items) {
  const kept = new Set(ids);
  for (const id of kept) {
    for (const need of items[id].needs) kept.add(need);
  }
  return [...kept].sort((a, b) => a - b);
}

export function projectIds({ query, items }, reverse = false) {
  const features = items.map(item => item.features);
  const ranked = rank(query, features, true, reverse);
  const top = ranked.slice(0, 2).map(r => r.id);
  const direct = features.flatMap((item, i) => (covers(query, item) ? [i] : []));
  return {
    flat2: rank(query, features, false, reverse)
      .slice(0, 2)
      .map(r => r.id),
    typed2: top,
    direct,
    top2CheckedLinks: closure(
      top.filter(i => covers(query, features[i])),
      items,
    ),
    directLinks: closure(direct, items),
  };
}

// Preserve the original single-digit audit format for the frozen oracle fixtures.
export function project(input, reverse) {
  if (input.items.length > 10) throw Error('Use projectIds for multi-digit record IDs');
  return Object.fromEntries(
    Object.entries(projectIds(input, reverse)).map(([method, ids]) => [
      method,
      ids.sort((a, b) => a - b).join('') || '-',
    ]),
  );
}

function compare(suite, { left, right, fields, observation }) {
  if (suite === 'V7') {
    left = atoms(observation)
      .filter(atom => fields.includes(atom.split('=')[0]))
      .join(' ');
  }
  const flat = cosine(left, right, false);
  const typed = cosine(left, right, true);
  const same = covers(left, right) && covers(right, left);
  const family = atoms(left)
    .filter(a => /^(task|object)=/.test(a))
    .join(' ');
  const direct = suite === 'V5' ? covers(family, right) && !same : suite === 'V6' ? same : covers(left, right);
  return {
    flat80: flat >= 0.8,
    typed80: typed >= 0.8,
    identicalVector: typed === 1,
    direct,
    flatScore: flat,
    typedScore: typed,
  };
}

export function evaluate(suite, input, reverse) {
  if (input.right !== undefined) return compare(suite, input);
  return typeof input.items[0] === 'string' ? select(input, reverse) : project(input, reverse);
}

export function classify(expected, answer) {
  if (typeof expected === 'boolean') {
    return expected ? (answer ? 'tp' : 'fn') : answer ? 'fp' : 'tn';
  }
  if (answer === expected) return expected === '-' ? 'hold' : 'correct';
  if (expected === '-') return 'overclaim';
  return answer === '-' ? 'miss' : 'wrong';
}

function bytes(input, ids) {
  // A handoff retains the unmodified payload.
  const lines = input.items.filter((_, i) => ids === '-' || ids.includes(String(i)));
  return Buffer.byteLength(lines.map(item => item.text).join('\n'));
}

export function* cases(extra = false) {
  const counts = {};
  for (const { suite, input, expected } of extra ? stress() : [...selections(), ...projections(), ...comparisons()]) {
    const id = (counts[suite] = (counts[suite] ?? 0) + 1);
    yield { panel: extra ? 'stress' : 'base', suite, id, input, expected };
  }
}

export function* audit(extra = false) {
  for (const { panel, suite, id, input, expected } of cases(extra)) {
    const { flatScore, typedScore, ...methods } = evaluate(suite, input, false);
    const reversed = evaluate(suite, input, true);
    for (const [method, answer] of Object.entries(methods)) {
      const row = { panel, suite, id, input, expected, method, answer, outcome: classify(expected, answer) };
      if (flatScore !== undefined) Object.assign(row, { flatScore, typedScore });
      else {
        row.reversed = reversed[method];
        row.flip = answer !== row.reversed;
        if (suite === 'V3' || suite === 'V4') {
          row.originalBytes = bytes(input, '-');
          row.bytes = bytes(input, answer);
          row.lost = expected !== '-' && answer !== '-' && [...expected].some(i => !answer.includes(i));
        }
      }
      yield row;
    }
  }
}

export function summary(extra = false) {
  const result = {};
  for (const row of audit(extra)) {
    const suite = (result[row.suite] ??= {});
    const stats = (suite[row.method] ??=
      typeof row.expected === 'boolean'
        ? { tp: 0, tn: 0, fp: 0, fn: 0 }
        : { correct: 0, hold: 0, miss: 0, wrong: 0, overclaim: 0, flips: 0 });
    stats[row.outcome]++;
    if (row.flip) stats.flips++;
    for (const key of ['originalBytes', 'bytes', 'lost']) {
      if (row[key] !== undefined) stats[key] = (stats[key] ?? 0) + Number(row[key]);
    }
  }
  return Object.fromEntries(Object.entries(result).sort());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'export') {
    for (const extra of [false, true]) {
      for (const { panel, suite, id, input } of cases(extra)) {
        console.log(JSON.stringify({ panel, suite, id, input }));
      }
    }
  } else if (process.argv[2] === 'audit') {
    for (const extra of [false, true]) {
      for (const row of audit(extra)) console.log(JSON.stringify(row));
    }
  } else console.log(JSON.stringify({ base: summary(), stress: summary(true) }, null, 2));
}
