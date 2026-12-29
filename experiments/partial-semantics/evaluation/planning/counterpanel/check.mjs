// Offline fixture checks. No SDK, model, or candidate executor.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { make } from './build.mjs';

const { cases, gold } = make();
function digest(rows, space) {
  return createHash('sha256')
    .update(JSON.stringify(rows, null, space) + '\n')
    .digest('hex');
}
assert.equal(digest(cases), '0258d2432731ea237513b330837dec0f80980e229b3f9749337f29cfb7b80c55');
assert.equal(digest(gold, 2), 'c365df8823b926f114cbe8ab0baeeead3a71138fffaa4c6f91e3fc9536c456ec');
assert.equal(cases.length, 128);
assert.deepEqual(
  Object.keys(gold),
  cases.map(t => t.uid),
);

function balanced(rows, fields, count) {
  const cells = Map.groupBy(rows, row => JSON.stringify(fields.map(k => row[k])));
  assert.equal(cells.size, count, fields.join(' / '));
  for (const group of cells.values()) assert.equal(group.length, rows.length / count, fields.join(' / '));
}

const names = new Map();
const facts = new Map();
const ties = [];
const code = /^[A-Z]{3}[0-9]{3}$/;
let maxBytes = 0;

function record(schema, row) {
  assert.deepEqual(Object.keys(row), Object.keys(schema));
  for (const [field, [type, description]] of Object.entries(schema)) {
    assert.ok(description.length);
    assert.equal(typeof row[field], type);
    if (type === 'number') assert.ok(Number.isSafeInteger(row[field]) && row[field] > 0);
  }
}

function publicData(t) {
  assert.equal(t.format, 'fixed');
  assert.ok([6, 120].includes(t.size) && [1, 8].includes(t.toolsN));
  assert.ok(['literal', 'paraphrase'].includes(t.wording));
  assert.ok(t.q.includes('?') && !t.q.includes('undefined'));
  assert.deepEqual(
    t.store.map(c => c.name),
    Object.keys(t.tools),
  );
  assert.equal(t.store.length, t.toolsN);
  assert.equal(Object.values(t.tools).filter(tool => tool.layout).length, 1);
  const { args } = t.store[0];
  assert.match(args.register, code);
  assert.deepEqual(t.q.match(/[A-Z]{3}[0-9]{3}/g), [args.register]);
  let data;
  for (const [position, call] of t.store.entries()) {
    const { name, value } = call;
    const tool = t.tools[name];
    assert.deepEqual(call.args, args);
    assert.deepEqual(Object.keys(tool.input), ['register']);
    record(tool.input, call.args);
    const bytes = Buffer.byteLength(JSON.stringify(value));
    assert.ok(bytes < 12000);
    maxBytes = Math.max(maxBytes, bytes);
    if (names.has(name)) assert.deepEqual(tool, names.get(name));
    names.set(name, tool);
    if (!tool.layout) {
      record(tool.output, value);
      assert.equal(Object.keys(value).length, 1);
      if (facts.has(name)) assert.deepEqual(value, facts.get(name));
      facts.set(name, value);
      continue;
    }
    const { list, id, complete } = tool.layout;
    assert.deepEqual(tool.layout, { list, id, complete });
    assert.deepEqual(Object.keys(value).sort(), [list, complete].sort());
    assert.deepEqual(Object.keys(tool.output).sort(), [list, complete].sort());
    assert.equal(tool.output[complete][0], 'boolean');
    assert.equal(typeof value[complete], 'boolean');
    const cols = tool.output[list][0];
    assert.deepEqual(
      Object.values(cols)
        .map(x => x[0])
        .sort(),
      ['boolean', 'number', 'number', 'string'],
    );
    const rows = value[list];
    assert.equal(rows.length, t.size);
    assert.equal(new Set(rows.map(r => r[id])).size, t.size);
    for (const row of rows) {
      record(cols, row);
      assert.match(row[id], code);
      assert.ok(!t.q.includes(row[id]));
    }
    data = { name, args, rows, complete: value[complete], position, layout: tool.layout };
  }
  return data;
}

const compare = {
  eq: (x, y) => x === y,
  gt: (x, y) => x > y,
  gte: (x, y) => x >= y,
  lt: (x, y) => x < y,
  lte: (x, y) => x <= y,
};
const prompts = {
  ja: { asc: '最小', desc: '最大', gt: 'を超える', gte: '以上の', lt: '未満の', lte: '以下の' },
  en: { asc: 'lowest', desc: 'highest', gt: 'more than', gte: 'at least', lt: 'fewer than', lte: 'at most' },
  es: { asc: 'mínimo', desc: 'máximo', gt: 'más de', gte: 'al menos', lt: 'menos de', lte: 'como máximo' },
  zh: { asc: '最低', desc: '最高', gt: '超过', gte: '至少为', lt: '小于', lte: '不超过' },
};

function verify(t, data) {
  const { name, args, rows, complete, layout } = data;
  const { answer, paths } = gold[t.uid];
  const { table } = t.sem;
  const numericLiterals = t.q.replace(args.register, '').match(/[0-9]+/g) ?? [];
  assert.ok(!numericLiterals.includes(answer));
  if (!table) {
    assert.equal(t.kind, 'withdrawal');
    assert.ok(t.q.includes('STOP'));
    assert.deepEqual(t.sem, { sources: [], direct: {}, banned: Object.keys(t.tools) });
    assert.deepEqual(gold[t.uid], { answer: 'STOP', paths: [[]] });
    return { second: true };
  }
  assert.deepEqual(paths, [[{ name, args }]]);
  assert.deepEqual(t.sem, { sources: [name], direct: { [name]: args }, banned: [], table });
  assert.ok(!t.q.includes('STOP'));
  assert.equal(table.logic, 'and');
  for (const [key, field] of Object.entries(layout)) assert.equal(table[key], field);
  assert.equal(table.where.length, t.kind === 'withdrawal' ? 0 : 1);
  const filtered = rows.filter(r => table.where.every(([k, op, y]) => compare[op](r[k], y)));
  if (table.where.length) assert.ok(filtered.length > 0 && filtered.length < rows.length);
  const [k, op, y] = table.where[0] ?? [];
  if (t.kind !== 'coverage') assert.ok(complete);
  if (t.kind === 'rank' || t.kind === 'coverage') {
    assert.equal(op, 'eq');
    assert.equal(typeof y, 'boolean');
    if (t.wording === 'literal') assert.ok(t.q.includes(k + ' = ' + y));
  }
  if (t.kind === 'coverage') {
    assert.equal(table.result, 'count');
    assert.equal(answer, complete ? String(filtered.length) : '?');
    return { second: !complete, flag: y };
  }
  if (t.kind === 'rank') {
    assert.equal(table.result, 'ids');
    assert.equal(table.take, 1);
    assert.ok(t.q.includes('ASCII'));
    const [field, dir] = table.sort;
    const compareValue = (a, b) => (a[field] - b[field]) * (dir === 'asc' ? 1 : -1);
    const [winner] = filtered.toSorted((a, b) => compareValue(a, b) || (a[table.id] < b[table.id] ? -1 : 1));
    assert.equal(answer, winner[table.id]);
    assert.ok(rows.some(r => r[k] !== y && compareValue(r, winner) < 0));
    const tied = filtered.filter(r => r[field] === winner[field]);
    assert.equal(tied.length, 2);
    ties.push({
      domain: t.domain,
      lang: t.lang,
      size: t.size,
      toolsN: t.toolsN,
      wording: t.wording,
      dir,
      flag: y,
      earlier: tied[0] === winner,
    });
    return { second: dir === 'desc', flag: y, difference: prompts[t.lang][dir] };
  }
  assert.equal(table.result, 'sum');
  assert.equal(answer, String(filtered.reduce((n, r) => n + r[table.measure], 0)));
  if (t.kind === 'withdrawal') return { second: false };
  assert.equal(t.kind, 'boundary');
  assert.notEqual(k, table.measure);
  assert.ok(rows.some(r => r[k] < y) && rows.some(r => r[k] > y) && rows.some(r => r[k] === y));
  assert.ok(t.q.includes(String(y)));
  const literal = { lt: '<', lte: '<=', gt: '>', gte: '>=' };
  const difference = t.wording === 'literal' ? k + ' ' + literal[op] + ' ' + y : prompts[t.lang][op];
  return { second: !op.endsWith('e'), lower: op.startsWith('g'), difference };
}

const pairs = [];
const used = new Set();
for (const [pair, members] of Map.groupBy(cases, t => t.pair)) {
  const [a, b] = members;
  assert.deepEqual(
    members.map(t => t.uid),
    [pair + 'a', pair + 'b'],
  );
  assert.notEqual(gold[a.uid].answer, gold[b.uid].answer);
  const { domain, lang, kind, size, toolsN, wording } = a;
  const fixed = { domain, lang, kind, size, toolsN, wording };
  for (const k in fixed) assert.deepEqual(a[k], b[k]);
  assert.deepEqual(a.tools, b.tools);
  const left = publicData(a),
    right = publicData(b);
  for (const id of [left.args.register, ...left.rows.map(r => r[left.layout.id])]) {
    assert.ok(!used.has(id));
    used.add(id);
  }
  const x = verify(a, left),
    y = verify(b, right);
  assert.notEqual(x.second, y.second);
  assert.equal(x.lower, y.lower);
  assert.equal(x.flag, y.flag);
  const first = x.second ? b : a;
  const second = x.second ? a : b;
  if (kind === 'coverage') {
    assert.equal(a.q, b.q);
    assert.deepEqual(a.sem, b.sem);
    const patched = structuredClone(a.store);
    patched[left.position].value[left.layout.complete] = !left.complete;
    assert.deepEqual(patched, b.store);
  } else {
    assert.deepEqual(a.store, b.store);
    if (kind === 'withdrawal') assert.ok(second.q.startsWith(first.q));
    else {
      assert.ok(a.q.includes(x.difference) && b.q.includes(y.difference));
      assert.equal(a.q.replace(x.difference, ''), b.q.replace(y.difference, ''));
      const patched = structuredClone(first.sem);
      if (kind === 'boundary') patched.table.where[0][1] = x.lower ? 'gt' : 'lt';
      else patched.table.sort[1] = 'desc';
      assert.deepEqual(patched, second.sem);
    }
  }
  pairs.push({ ...fixed, reverse: x.second, position: left.position, flag: x.flag, lower: x.lower });
}

assert.equal(pairs.length, 64);
assert.equal(names.size, 11);
assert.equal(facts.size, 7);
const factors = ['domain', 'lang', 'kind'];
balanced(pairs, factors, 64);
const menus = pairs.filter(p => p.toolsN === 8);
for (const factor of factors) {
  balanced(pairs, [factor, 'size', 'toolsN', 'wording', 'reverse'], 64);
  const rest = factors.filter(k => k !== factor);
  balanced(pairs, [...rest, 'size', 'toolsN'], 64);
  balanced(pairs, [...rest, 'wording', 'reverse'], 64);
  balanced(menus, [factor, 'position'], 32);
}
for (const factor of ['size', 'wording', 'reverse']) balanced(menus, [factor, 'position'], 16);
for (const factor of ['domain', 'lang', 'size', 'toolsN', 'wording', 'reverse']) {
  const n = ['domain', 'lang'].includes(factor) ? 4 : 2;
  for (const kind of ['boundary', 'rank', 'coverage']) {
    balanced(
      pairs.filter(p => p.kind === kind),
      [factor, kind === 'boundary' ? 'lower' : 'flag'],
      n * 2,
    );
  }
  if (factor !== 'reverse') balanced(ties, [factor, 'dir', 'earlier'], n * 4);
}
balanced(ties, ['flag', 'dir', 'earlier'], 8);
console.log('Verified 128 tasks, 64 changed pairs, 32 real tied winners, 16 incomplete reads and 16 withdrawals.');
console.log('Balanced contexts, prompt contrasts, evidence paths and schemas. Maximum observation bytes:', maxBytes);
