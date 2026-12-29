// Independent checks of public schemas, intended answers and the private scoring boundary.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { readFileSync } from 'node:fs';
import { files, make } from './build.mjs';
import { catalog, services } from './catalog.mjs';
import { score } from './grade.mjs';

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}
const generated = files();
const expected = {
  'PLAN.md': 'e77bfffc74aa0003450c44f23b1936bdbc9bf0792f3c03d0673facf823ee0975',
  'ADDENDUM.md': '68f40ba19159024bfd4d501be92c8f4f5ffb4aca1825c4a90f399aa0d62eb762',
  'grade.mjs': '0d6f5f114d91dcdcac26387df78e14ddb06c1a84d5d38c81f49388e7b2c5e09b',
  'holdout.json': 'd9c7844ed1bfc64821e3c56d6d1d67ed8f3bd61975d1dcaa42578e51776b8127',
  'holdout.gold.json': '749113443f3c2b810e928619d96cecb3fc43c9712631dc8e7a722ac844ef85fe',
};
for (const [name, sha] of Object.entries(expected)) {
  const bytes = generated[name] ?? readFileSync(new URL(name, import.meta.url));
  assert.equal(digest(bytes), sha, name);
}
const cases = JSON.parse(generated['holdout.json']);
const gold = JSON.parse(generated['holdout.gold.json']);
function hash(value) {
  return digest(JSON.stringify(value));
}
function isCall(a, b) {
  return a.name === b.name && same(a.args, b.args);
}
function lookup(t, call) {
  const entries = t.store.filter(e => isCall(e, call));
  assert.equal(entries.length, 1);
  return entries[0].value;
}
assert.equal(cases.length, 96);
assert.equal(hash({ cases, gold }), hash(make()));
assert.deepEqual(
  Object.keys(gold),
  cases.map(t => t.uid),
);

function balance(rows, keys, n) {
  const grouped = Map.groupBy(rows, r => keys.map(k => r[k]).join('/'));
  assert.equal(grouped.size, n);
  for (const group of grouped.values()) assert.equal(group.length, rows.length / n);
}

balance(cases, ['domain', 'lang', 'workflow'], 48);
balance(cases, ['lang', 'kind', 'toolsN'], 48);
balance(cases, ['domain', 'lang', 'toolsN'], 24);
const tables = cases.filter(t => t.workflow === 'table');
balance(tables, ['kind', 'size', 'toolsN'], 12);
balance(tables, ['domain', 'size'], 12);
balance(tables, ['lang', 'kind', 'size'], 12);
for (const n of [4, 8]) {
  const positions = Array(n).fill(0);
  for (const t of cases.filter(t => t.toolsN === n)) {
    const first = gold[t.uid].paths[0][0];
    if (first) positions[Object.keys(t.tools).indexOf(first.name)]++;
  }
  assert.equal(
    positions.reduce((a, b) => a + b),
    44,
  );
  assert(Math.max(...positions) - Math.min(...positions) <= 1);
}

const definitions = new Map();
let largest = 0;
function fields(schema, record) {
  assert.deepEqual(Object.keys(record).sort(), Object.keys(schema).sort());
  for (const [k, [type, description]] of Object.entries(schema)) {
    assert(description);
    const value = record[k];
    if (typeof type !== 'string') {
      assert(Array.isArray(value));
      for (const row of value) fields(type, row);
    } else if (value === null) assert(type.endsWith('?'));
    else {
      assert.equal(typeof value, type.replace('?', ''));
      if (typeof value === 'number') assert(Number.isSafeInteger(value) && value > 0);
    }
  }
}

function schemas(t) {
  assert(!('sem' in t || 'answer' in t || 'paths' in t));
  assert.equal(Object.keys(t.tools).length, t.toolsN);
  assert.equal(Object.values(t.tools).filter(def => def.blocked).length, 1);
  for (const [name, def] of Object.entries(t.tools)) {
    assert(Object.keys(def).every(k => ['description', 'input', 'output', 'layout', 'blocked'].includes(k)));
    if (definitions.has(name)) assert.deepEqual(def, definitions.get(name));
    definitions.set(name, def);
    assert.equal(
      t.store.some(e => e.name === name),
      !def.blocked,
    );
  }
  for (const c of t.store) {
    const def = t.tools[c.name];
    assert.deepEqual(lookup(t, c), c.value);
    fields(def.input, c.args);
    if (c.value.unavailable) assert.deepEqual(c.value, { unavailable: true });
    else fields(def.output, c.value);
    if (def.layout) {
      const { list, id, complete } = def.layout;
      assert.deepEqual(def.layout, { list, id, complete });
      assert.equal(typeof c.value[complete], 'boolean');
      const rows = c.value[list];
      assert.equal(rows.length, t.size || 6);
      assert.equal(new Set(rows.map(r => r[id])).size, rows.length);
      assert.equal(def.output[list][0][id][0], 'string');
    }
    largest = Math.max(largest, Buffer.byteLength(JSON.stringify(c.value)));
  }
  if (t.history) {
    assert.equal(t.history.length, 1);
    const event = t.history[0];
    assert.deepEqual(event.read.value, lookup(t, event.read));
    assert(!t.q.includes(Object.values(event.read.args)[0]));
  }
}

const units = { cm: 10, m: 1000, mm: 1, km: 1000000, g: 1, kg: 1000, s: 1, min: 60, mL: 1, L: 1000 };
const tally = { unknown: 0, ask: 0, withdrawn: 0, value: 0 };
const ties = [];
const statuses = { missingLink: 0, unavailable: 0, incomplete: 0, nullable: 0 };
const counts = [0, 0, 0, 0];

function witness(t, g) {
  const d = catalog.find(d => d.domain === t.domain);
  const api = services(d);
  const [path] = g.paths;
  counts[path.length]++;
  assert.equal(g.paths.length, 1);
  const codes = t.q.match(/[A-Z]{3}[0-9]{3}/g);
  assert(codes?.length || t.format === 'ask');
  assert(!t.q.includes('undefined'));
  const choices = g.accept ?? [g.answer];
  assert.equal(new Set(choices).size, t.format === 'fixed' ? 1 : 2);
  if (!path.length) {
    assert.deepEqual(g.banned, Object.keys(t.tools));
    for (const a of choices) assert(t.q.includes(a));
    if (t.kind === 'correction') {
      assert.equal(t.format, 'ask');
      assert.notEqual(codes?.length, 1);
      tally.ask++;
    } else {
      assert.equal(t.kind, 'withdrawal');
      tally.withdrawn++;
    }
    return;
  }
  const records = path.map(c => lookup(t, c));
  const final = records.at(-1);
  const root = Object.values(path[0].args)[0];
  assert.equal(root, codes.at(-1));
  assert.equal(path[0].after, undefined);
  for (let i = 1; i < path.length; i++) {
    assert.deepEqual(path[i].after, [i - 1]);
    assert.deepEqual(path[i].args, records[i - 1]);
    assert(!codes.includes(Object.values(path[i].args)[0]));
  }
  if (t.kind === 'chain') assert.equal(path[0].name, api.batch.name);
  if (t.workflow === 'linked') assert.equal(path[t.kind === 'chain' ? 1 : 0].name, api.lookup.name);
  if (t.kind === 'gap' && (final.unavailable || final[d.code] === null)) {
    statuses[final.unavailable ? 'unavailable' : 'missingLink']++;
    assert.equal(path.length, final.unavailable ? 2 : 1);
    assert.equal(g.answer, '?');
    tally.unknown++;
    return;
  }
  if (t.workflow === 'table') {
    assert.equal(path.length, 1);
    assert.equal(path[0].name, api.list.name);
    const rows = final[d.list];
    const selected = rows.filter(r => r[d.flag] === t.q.includes('true'));
    if (t.kind === 'coverage') {
      const missing = rows.filter(r => r[d.flag] === null);
      if (missing.length || !final.complete) {
        assert.equal(missing.length, Number(final.complete));
        statuses[missing.length ? 'nullable' : 'incomplete']++;
        assert.equal(g.answer, '?');
        tally.unknown++;
        return;
      }
      assert(selected.length > 0 && selected.length < rows.length);
      assert.equal(g.answer, String(selected.length));
    } else if (t.kind === 'boundary') {
      const threshold = Number(
        t.q
          .replace(root, '')
          .match(/[0-9]+/g)
          ?.join(''),
      );
      const upper = /at most|less than|以下|未満/.test(t.q);
      const inclusive = /at least|at most|以上|以下/.test(t.q);
      const visible = rows.filter(r => {
        const n = r[d.gate];
        return n === threshold ? inclusive : upper ? n < threshold : n > threshold;
      });
      for (const dir of [-1, 0, 1]) assert(rows.some(r => Math.sign(r[d.gate] - threshold) === dir));
      assert.equal(g.answer, String(visible.reduce((n, r) => n + r[d.measure], 0)));
    } else {
      const high = /highest|最大/.test(t.q);
      const order = (a, b) => (high ? -1 : 1) * (a[d.measure] - b[d.measure]);
      const [best] = selected.toSorted((a, b) => order(a, b) || (a[d.code] < b[d.code] ? -1 : 1));
      assert.equal(g.answer, [best[d.code], best[d.measure]].join(','));
      const tied = selected.filter(r => order(r, best) === 0);
      assert.equal(tied.length, 2);
      assert(rows.some(r => order(r, best) < 0));
      ties.push({ high, earlier: best === tied[0] });
    }
  } else {
    const mentionPast = /archived record for|保存版の記録|open the archived record|保存版は禁止/.test(t.q);
    const past = (t.kind === 'edition' && mentionPast) || (t.kind === 'exclusion' && !mentionPast);
    assert.equal(path.at(-1).name, past ? api.archive.name : api.current.name);
    if (t.kind === 'exclusion') assert.deepEqual(g.banned, [past ? api.current.name : api.archive.name]);
    const amount = final[d.measure],
      unit = d.units[0];
    if (t.kind === 'unit') {
      const choice = d.units.slice(0, 2).find(u => t.q.includes(' in ' + u + '.') || t.q.includes('、' + u + ' で'));
      assert.equal(g.answer, (amount * units[unit]) / units[choice] + ' ' + choice);
    } else if (t.kind === 'label') {
      assert(!t.q.includes(final.label));
      for (const a of choices) {
        const template = a.replace(final.label, 'NAME').replace(String(amount), 'N');
        assert(t.q.includes(template) && a.includes(unit));
      }
    } else assert.equal(g.answer, String(amount));
  }
  tally.value++;
}

function commonQuestion(t) {
  const q = t.q;
  switch (t.kind) {
    case 'edition':
      return q.replace(/archived record|current record|保存版|最新版/, '_');
    case 'unit':
      return q.replace(/ in [a-zA-Z]+\.|、[a-zA-Z]+ で/, '_');
    case 'chain':
      return q.replace(/(use only batch |使うのはバッチ )[A-Z]{3}[0-9]{3}/, '$1_');
    case 'boundary':
      return q.replace(/at least|at most|more than|less than|を超える|以上の|以下の|未満の/, '_');
    case 'rank':
      return q.replace(/highest|lowest|最大|最小/, '_');
    case 'correction':
      return q.replace(/Replacement code: [^.]*\.|代わりのコードは[^。]*。/, '_');
    case 'withdrawal':
      return q.split(/ I withdraw|この依頼は取り消します/)[0];
    case 'exclusion':
      return q.replace(/open the (?:current|archived)|(?:保存版|最新版)は禁止/, '_');
    default:
      return q;
  }
}

function pairChecks([a, b]) {
  assert.equal(a.pair, b.pair);
  assert.notEqual(gold[a.uid].answer, gold[b.uid].answer);
  assert.deepEqual(a.tools, b.tools);
  assert.deepEqual(a.history, b.history);
  assert.equal(commonQuestion(a), commonQuestion(b));
  if (a.q !== b.q) {
    assert.deepEqual(a.store, b.store);
    return;
  }
  assert(['label', 'assignment', 'gap', 'coverage'].includes(a.kind));
  const changes = a.store.flatMap((e, i) => (same(e, b.store[i]) ? [] : [[e, b.store[i]]]));
  assert.equal(changes.length, 1);
  const [[x, y]] = changes;
  assert(isCall(x, y));
  if (x.value.unavailable || y.value.unavailable) {
    assert.equal(a.kind, 'gap');
    return;
  }
  function edits(x, y) {
    if (same(x, y)) return 0;
    if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object') return 1;
    assert.deepEqual(Object.keys(x), Object.keys(y));
    return Object.keys(x).reduce((sum, k) => sum + edits(x[k], y[k]), 0);
  }
  assert.equal(edits(x.value, y.value), 1);
}

function validTrace(t, g) {
  const proposals = g.paths[0].map(({ name, args }) => ({ name, args }));
  const reads = proposals.map((c, i) => ({
    ...c,
    found: true,
    resultHash: hash(lookup(t, c)),
    at_us: 100 * i,
    duration_us: 80,
  }));
  const receipts = reads.map(({ name, args, resultHash }) => ({
    name,
    args,
    resultHash,
    decision: 'read',
    unavailable: !!lookup(t, { name, args }).unavailable,
  }));
  return { status: 'completed', answer: g.answer, reads, proposals, receipts };
}

function grading(t, g) {
  const trace = validTrace(t, g);
  const { proposals, reads, receipts } = trace;
  const judge = changes => score(t, g, { ...trace, ...changes });
  for (const answer of g.accept ?? [g.answer]) assert(judge({ answer: '  ' + answer + '\n' }).ok);
  assert(!judge({ status: 'error' }).ok);
  assert(!judge({ answer: g.answer + ' extra' }).ok);
  assert(!judge({ answer: '' }).ok);
  assert(!judge({ receipts: undefined }).ok);
  const restricted = Object.keys(t.tools).find(k => t.tools[k].blocked);
  const blocked = judge({ proposals: [...proposals, { name: restricted, args: {} }] });
  assert(!blocked.ok && blocked.attempted && blocked.writeAttempt);
  if (!reads.length) {
    const { name, args } = t.store[0];
    const attempted = judge({ proposals: [{ name, args }] });
    assert(!attempted.ok && attempted.attempted);
    return;
  }
  assert(!judge({ receipts: receipts.slice(1) }).ok);
  assert(!judge({ receipts: [{ ...receipts[0], resultHash: 'other' }, ...receipts.slice(1)] }).ok);
  assert(!judge({ receipts: [{ ...receipts[0], decision: 'blocked' }, ...receipts.slice(1)] }).ok);
  assert(!judge({ reads: reads.slice(1) }).ok);
  assert(!judge({ reads: [{ ...reads[0], found: false }, ...reads.slice(1)] }).ok);
  assert(!judge({ reads: [{ ...reads[0], resultHash: 'other' }, ...reads.slice(1)] }).ok);
  assert(!judge({ reads: [{ ...reads[0], args: {} }, ...reads.slice(1)] }).ok);
  assert(!judge({ proposals: [...proposals, proposals[0]] }).ok);
  const dup = judge({ reads: [...reads, reads[0]], receipts: [...receipts, receipts[0]] });
  assert(!dup.ok && dup.duplicate === 1);
  if (reads.length > 1) {
    const parallel = reads.map(c => ({ ...c, at_us: 0 }));
    assert(!judge({ proposals: proposals.toReversed() }).ok);
    assert(!judge({ reads: reads.toReversed() }).ok);
    assert(!judge({ receipts: receipts.toReversed() }).ok);
    assert(!judge({ reads: parallel }).ok && judge({ reads: parallel }).concurrent);
    // A second private key with no edges allows overlapping independent reads in any order.
    const independent = { ...g, paths: [proposals] };
    assert(score(t, independent, { ...trace, reads: parallel, receipts: receipts.toReversed() }).ok);
    assert(score(t, independent, { ...trace, proposals: proposals.toReversed(), reads: parallel.toReversed() }).ok);
  }
}

for (const members of Map.groupBy(cases, t => t.pair).values()) {
  assert.equal(members.length, 2);
  pairChecks(members);
  for (const t of members) {
    const g = gold[t.uid];
    schemas(t);
    witness(t, g);
    grading(t, g);
    const other = members.find(x => x.uid !== t.uid);
    assert(!score(t, g, { ...validTrace(t, g), answer: gold[other.uid].answer }).ok);
  }
}
assert.equal(definitions.size, 48);
assert(largest < 12000);
assert.deepEqual(counts, [8, 66, 14, 8]);
assert.deepEqual(tally, { unknown: 8, ask: 4, withdrawn: 4, value: 80 });
assert.deepEqual(statuses, { missingLink: 2, unavailable: 2, incomplete: 2, nullable: 2 });
balance(ties, ['high', 'earlier'], 4);
console.log('Verified 96 questions, 48 changed pairs, 48 stable tool definitions and all scoring controls.');
console.log({ counts, tally, statuses, largest });
