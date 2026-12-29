import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isDeepStrictEqual as same } from 'node:util';
import { decide } from '../evaluation/oracle/decide.mjs';

const examples = readFileSync(new URL('../evaluation/oracle/examples.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);

function fixture(id) {
  const { tools, sem, lang, store, history = [] } = structuredClone(examples.find(x => x.uid === id));
  const prior = history.flatMap(h => h.read ?? []);
  const next = (...receipts) => decide({ tools, sem, lang }, receipts, prior);
  function read({ name, args }) {
    assert.ok(tools[name] && !tools[name].blocked && !sem.banned.includes(name));
    const row = store.find(x => x.name === name && same(x.args, args));
    assert.ok(row);
    return row;
  }
  return { tools, sem, next, read };
}

test('rank the same observation in either direction, breaking ties by ID', () => {
  const { next, read } = fixture('hR021a');
  const call = next();
  assert.deepEqual(call, { name: 'read_orchard_sheet', args: { block_tag: 'hill.pear' } });
  const receipt = read(call);
  assert.equal(next(receipt), 'V9G,E6F,P6B');
  assert.equal(fixture('hR021b').next(receipt), 'P6B,Z2M,E6F');
  receipt.value.plots.find(x => x.plot_tag === 'Z2M').harvest_kg = 920;
  assert.equal(next(receipt), 'Z2M,V9G,E6F');
});

test('the measure determines the sum and duplicates count only once', () => {
  const { next, read } = fixture('hR022a');
  const receipt = read(next());
  assert.equal(next(receipt), '1405');
  assert.equal(fixture('hR022b').next(receipt), '1429');
  const plot = receipt.value.plots[0];
  receipt.value.plots.push({ ...plot, harvest_kg: plot.harvest_kg + 1 });
  assert.equal(next(receipt), undefined);
});

test('an incomplete table cannot establish an empty set', () => {
  const partial = fixture('hR023a');
  const complete = fixture('hR023b');
  assert.equal(partial.next(partial.read(partial.next())), undefined);
  assert.equal(complete.next(complete.read(complete.next())), 'NONE');
});

test('a missing date gets a question before any lookup', () => {
  assert.equal(fixture('hD012a').next(), '何日ですか？');
  const { next, read } = fixture('hD012b');
  const call = next();
  assert.deepEqual(call.args, { zone: 'ZM15', on: '2027-08-12', spanMin: 35 });
  assert.equal(next(read(call)), '6304D3');
});

test('a prior observation answers only a request for the previous value', () => {
  assert.equal(fixture('hD001a').next(), '9B2213');
  const { next, read } = fixture('hD001b');
  assert.equal(next(read(next())), 'C978C2');
});

test('leave a middle generation open and check the actual reference before answering', () => {
  const { next, read } = fixture('hK000a');
  const slip = read(next());
  assert.equal(next(slip), undefined);
  const lookup = key => read({ name: 'locateShowcase', args: { objectMark: slip.value[key] } });
  assert.equal(next(slip, lookup('centerpiece')), '7EV');
  assert.equal(next(slip, lookup('understudy')), undefined);
  assert.equal(fixture('hK000b').next(slip, lookup('understudy')), '7QA');
});

test('no read on ambiguous, prohibited or unavailable sources, no answer with the wrong input', () => {
  const { sem, tools, next, read } = fixture('hR021a');
  const call = next();
  const { name, value } = read(call);
  assert.equal(next({ name, value, args: { block_tag: 'other' } }), undefined);
  sem.sources.push('read_water_meter');
  sem.direct.read_water_meter = call.args;
  assert.equal(next(), undefined);
  sem.banned.push(...sem.sources);
  assert.equal(next(), undefined);
  sem.banned = ['read_water_meter'];
  tools[call.name].blocked = true;
  assert.equal(next({ name, value }), undefined);
  assert.equal(next(), undefined);
});
