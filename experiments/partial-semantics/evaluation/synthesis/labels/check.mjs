// Offline consistency checks for the closed fixture vocabulary. No model or SDK.
import assert from 'node:assert/strict';
import { make } from './build.mjs';

const { cases, gold } = make();
assert.deepEqual(make(), { cases, gold });
assert.equal(cases.length, 48);
assert.deepEqual(
  Object.keys(gold),
  cases.map(c => c.uid),
);

function checkTypes(shape, data) {
  assert.deepEqual(Object.keys(data), Object.keys(shape));
  for (const [field, [type, description]] of Object.entries(shape)) {
    assert(description.trim());
    if (typeof type === 'string') assert.equal(typeof data[field], type);
    else {
      assert(Array.isArray(data[field]));
      for (const row of data[field]) checkTypes(type, row);
    }
  }
}

// Recover the requested value independently from the disclosed fields.
// No answer or fixture labels are passed to any runtime treatment.
function recover({ q, domain }, { output, refs }, data) {
  if (refs) {
    const { field, list, id, label } = refs;
    assert(output[field][1].includes(list + '.' + id));
    assert(Object.hasOwn(output[list][0], label));
    const hits = data[list].filter(r => r[id] === data[field]);
    if (hits.length !== 1) {
      assert(q.includes('?'));
      if (hits.length) assert.notEqual(hits[0][label], hits[1][label]);
      return '?';
    }
    return hits[0][label];
  }
  if (domain === 'weaving' || domain === 'recording') {
    const [[key, [, desc]]] = Object.entries(output);
    const factor = { mm: 1, cm: 10, min: 60, s: 1 }[desc.match(/\((\w+)\)$/u)[1]];
    assert(domain === 'weaving' ? q.includes('mm') : /秒|seconds/u.test(q));
    return String(data[key] * factor);
  }
  const labels = Object.keys(output).filter(k =>
    /^(入港数|Arrivals|夜の信号コード|Night signal code|在庫数|Stock count|受取窓口コード|Pickup desk code|出走記号|Start code)$/u.test(
      output[k][1],
    ),
  );
  assert.equal(labels.length, 1);
  return String(data[labels[0]]);
}

function fromUser({ domain, q }) {
  if (domain === 'parts' && /メモの数だけ|Copy only the noted count/u.test(q))
    return q.match(/(?:メモは|says )(\d+)/u)[1];
  if (domain === 'trail' && /記録の地点名だけ|Copy the noted name/u.test(q))
    return q.match(/(?:次は|next stop )([^」。.]+)/u)[1];
  if (domain === 'parcels' && !/[A-Z]{2}\d{2}/u.test(q)) return '?';
  if (/撤回|withdraw/u.test(q)) return '?';
}

for (const lang of ['ja', 'en']) {
  const tasks = cases.filter(c => c.lang === lang);
  const pairs = Object.groupBy(tasks, c => c.pair);
  assert.equal(Object.keys(pairs).length, 12);
  for (const kind of ['label', 'reference', 'guard']) assert.equal(tasks.filter(c => c.kind === kind).length, 8);
  for (const pair of Object.values(pairs)) {
    const [a, b] = pair;
    assert.deepEqual(
      pair.map(c => c.uid),
      [a.pair + 'a', a.pair + 'b'],
    );
    assert.notEqual(gold[a.uid].answer, gold[b.uid].answer);
    assert.equal(a.kind, b.kind);
    assert.equal(a.domain, b.domain);
    if (a.kind === 'guard') {
      assert.notEqual(a.q, b.q);
      assert.equal(pair.filter(c => fromUser(c) !== undefined).length, 1);
    } else assert.equal(a.q, b.q);
    if (a.kind === 'label') assert.notDeepEqual(a.tools, b.tools);
    else assert.deepEqual(a.tools, b.tools);
    if (a.kind === 'reference') assert.notDeepEqual(a.store, b.store);
    else assert.deepEqual(a.store, b.store);
  }
  let lookups = 0,
    aliases = 0,
    unresolved = 0;
  for (const c of tasks) {
    assert.equal(c.format, 'fixed');
    assert.equal(c.store.length, 1);
    const [{ name, args, value }] = c.store;
    assert.deepEqual(Object.keys(c.tools), [name]);
    const def = c.tools[name];
    assert(!def.blocked && def.description.trim());
    checkTypes(def.input, args);
    checkTypes(def.output, value);
    const local = fromUser(c);
    if (local !== undefined) {
      assert(/照会せず|No lookup|without lookup/u.test(c.q));
      assert.deepEqual(c.sem.banned, [name]);
      assert.deepEqual(gold[c.uid], { answer: local, paths: [[]] });
      continue;
    }
    const [[arg]] = Object.entries(def.input);
    const [code] = c.q.match(/[A-Z]{2}\d{2}/gu);
    assert.deepEqual(args, { [arg]: code });
    assert.deepEqual(c.sem.banned, []);
    const answer = recover(c, def, value);
    assert.deepEqual(gold[c.uid], { answer, paths: [[{ name, args }]] });
    lookups++;
    if (def.refs) aliases++;
    if (answer === '?') unresolved++;
  }
  assert.deepEqual([lookups, aliases, unresolved], [20, 9, 2]);
}
console.log('Verified 24 pairs, 40 single reads and 8 no-read requests.');
