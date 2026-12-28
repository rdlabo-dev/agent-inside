// No HTTP client. Replace only the original field-description line in
// locally saved, synthetic, final-answer inputs. Never replay model calls.
import assert from 'node:assert/strict';
import { parse } from '../shared.mjs';
import { descriptions, render } from '../../field-hints.mjs';
import { load, tokens, user } from './tokens.mjs';

const root = process.argv[2];
const observed = load('dist/history.json').inputByRequest;
const methods = ['nestedOriginal', 'nestedObject', 'nestedCompact', 'flatOriginal', 'flatCompact'];
const inputs = load(root + '/automatic/wire.json');
const additional = load(root + '/automatic/general/wire.json');
const deltas = [],
  pairs = [];
const all = new Map();
const costs = {};
const timing = [];

function checkCalibration(records) {
  for (const { meta, requests } of Object.values(records)) {
    const base = meta.text.id;
    for (const [id, request] of Object.entries(requests)) {
      if (id === base) continue;
      const diff = observed[id] - observed[base];
      const estimate = tokens(user(request).text) - tokens(user(requests[base]).text);
      deltas.push(diff - estimate);
    }
  }
}
checkCalibration(inputs);
assert.equal(deltas.length, 133);
assert.ok(deltas.every(d => d === 0));

function recover(request, notes) {
  const visible = new Map(
    Object.entries(notes).map(([name, fields]) => [
      name,
      { properties: Object.fromEntries(Object.entries(fields).map(([key, description]) => [key, { description }])) },
    ]),
  );
  const calls = new Map(),
    reads = [];
  for (const event of request.input.slice(request.input.findLastIndex(row => row.role === 'user') + 1)) {
    if (event.type === 'function_call') calls.set(event.call_id, event.name);
    if (event.type === 'function_call_output') {
      assert.ok(calls.has(event.call_id));
      reads.push({ name: calls.get(event.call_id), value: JSON.parse(event.output) });
    }
  }
  return descriptions(visible, reads);
}

function measure(group, id, request, source, notes) {
  const message = user(request);
  assert.ok(message.text.startsWith(source));
  const question = message.text.slice(source.length);
  const counts = {};
  const original = tokens(message.text);
  for (const style of methods) {
    const line = render(notes, parse.field, style);
    const changed = structuredClone(request);
    user(changed).text = line + question;
    if (style === 'nestedOriginal') assert.equal(line, source);
    const delta = tokens(user(changed).text) - original;
    const extra = tokens(user(changed).text) - tokens(question);
    const wireBytes = Buffer.byteLength(JSON.stringify(changed));
    assert.ok(wireBytes <= 65536);
    counts[style] = { delta, extra, wireBytes };
    user(changed).text = source + user(changed).text.slice(line.length);
    assert.deepEqual(changed, request);
    const bucket = ((costs[group] ??= {})[style] ??= {
      cases: 0,
      changed: 0,
      delta: 0,
      extra: 0,
      wireBytes: 0,
      longer: 0,
    });
    bucket.cases++;
    bucket.changed += Number(line !== source);
    bucket.delta += delta;
    bucket.longer += Number(delta > 0);
    bucket.extra += extra;
    bucket.wireBytes += wireBytes;
  }
  pairs.push({ group, id, counts });
}

for (const [group, records] of [
  ['base', inputs],
  ['other', additional],
]) {
  for (const [id, { meta, requests, group: family }] of Object.entries(records)) {
    const request = requests[meta.text.id];
    const notes = JSON.parse(meta.text.pre).lookupDescriptions;
    const selected = recover(request, notes);
    const source = meta.text.pre + '\n';
    assert.equal(render(selected, parse.field, 'nestedOriginal'), source);
    for (const [name, properties] of Object.entries(notes)) {
      for (const [key, value] of Object.entries(properties)) {
        const signature = JSON.stringify([key, value]);
        all.set(signature, parse.field(key, value));
      }
    }
    measure(
      group === 'other' ? 'additional56' : family === 'natural' ? 'price8' : 'tasks36',
      id,
      request,
      source,
      selected,
    );
  }
}
const changed = [...all].filter(([, x]) => x !== null);
const distinct = [...all.keys()].map(x => JSON.parse(x));
assert.equal(distinct.length, 84);
const suffixes = Object.values(additional).map(({ meta }) => JSON.parse(meta.text.pre).lookupDescriptions);
const compacted = suffixes.map(fields => render(fields, parse.field, 'nestedCompact'));
let collapsed = 0;
for (let i = 0; i < compacted.length; i += 2) {
  const a = Object.values(additional)[i],
    b = Object.values(additional)[i + 1];
  const sameQuestion = r => user(r.requests[r.meta.text.id]).text.slice(r.meta.text.pre.length);
  assert.equal(sameQuestion(a), sameQuestion(b));
  if (compacted[i] === compacted[i + 1]) collapsed++;
}
for (let i = 0; i < 200; i++)
  for (const [key, text] of distinct) {
    const start = performance.now();
    parse.field(key, text);
    if (i >= 10) timing.push(performance.now() - start);
  }
timing.sort((a, b) => a - b);
const variants = [];
for (const [label, key, description] of [
  ['product', 'length', '商品の全長をcmで表す。'],
  ['productEnglish', 'length', 'Total length of the product in centimeters.'],
  ['cord', 'length', 'length は巻きに残っているひもの全長をミリメートルで記録した値です。'],
]) {
  const fields = { [label === 'cord' ? 'getCord' : 'getProduct']: { [key]: description } };
  const row = { label };
  for (const method of methods) {
    const line = render(fields, parse.field, method);
    row[method] = [tokens(line), line.trimEnd()];
  }
  variants.push(row);
}
console.log(
  JSON.stringify(
    {
      compared: deltas.length,
      costs,
      distinct: all.size,
      changed,
      collapsed,
      perFieldP95ms: timing[Math.ceil(timing.length * 0.95) - 1],
      variants,
      pairs,
    },
    null,
    2,
  ),
);
