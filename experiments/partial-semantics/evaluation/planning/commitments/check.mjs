// Verify the two input panels and reconstruct all scheduled blocks offline.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { make as confirmation } from '../confirmation/build.mjs';
import { make as challenge } from '../counterpanel/build.mjs';

function read(name) {
  return readFileSync(new URL(name, import.meta.url), 'utf8');
}
function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}
function hash(value) {
  return digest(JSON.stringify(value));
}
function sorted(values, seed) {
  return values.slice().sort((x, y) => hash([seed, x]).localeCompare(hash([seed, y])));
}
function manifest(file) {
  return Object.fromEntries(
    read(file)
      .trim()
      .split('\n')
      .map(line => [line.slice(66), line.slice(0, 64)]),
  );
}
const counter = manifest('counter-lock.sha256');
assert.equal(digest(read('counter-lock.sha256')), 'fd291e16195df9927a7d0e4611995229fb370729425a63479d2b723bd9689d0b');
for (const name of ['critique-plan.md', 'critique-addendum.md', 'counterpanel/PLAN.md'])
  assert.equal(digest(read('../' + name)), counter[name]);
assert.equal(digest(read('../prototype/contract.mjs')), counter['contract.mjs']);
const original = manifest('final.lock.sha256');
for (const phase of ['luna', 'terra', 'testLuna', 'testTerra']) {
  const extra = phase.startsWith('test');
  const files = manifest(phase + '.sha256');
  const inputs = extra ? counter : files;
  const config = read(extra ? 'challenge.json' : 'confirmation.json');
  assert.equal(digest(config), (extra ? counter : original)[phase + '.config.json']);
  const { dataset, arms } = JSON.parse(config);
  const { cases, gold } = (extra ? challenge : confirmation)();
  assert.equal(digest(JSON.stringify(cases, null, extra ? 0 : 2) + '\n'), inputs[dataset + '.json']);
  assert.equal(digest(JSON.stringify(gold, null, 2) + '\n'), inputs[dataset + '.gold.json']);
  const primary = Object.keys(arms).slice(0, 4);
  const controls = Object.keys(arms).slice(4);
  const blocks = [1, 2, 3].flatMap(rep =>
    sorted(
      cases.map(t => t.uid),
      ['research-606', phase, rep],
    ).map(uid => {
      const seed = ['stratified', phase, rep, uid];
      return { uid, rep, order: [...sorted(primary, seed), ...sorted(controls, seed)] };
    }),
  );
  assert.equal(digest(JSON.stringify(blocks, null, 1) + '\n'), files['runs/' + phase + '/blocks.json']);
  console.log(phase, cases.length, 'cases,', blocks.length * Object.keys(arms).length, 'scheduled trials verified');
}
