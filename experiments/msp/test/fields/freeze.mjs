// Recover a transport-neutral set of synthetic final turns. Validate the
// previous controls byte for byte. The portable meter needs no SDK or login.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { load, user } from './tokens.mjs';
import { turn, serialize } from './sdk.mjs';
import { insert, render } from '../../field-hints.mjs';
import { fresh } from './fresh.mjs';
import { parse } from '../shared.mjs';
const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const followup = process.argv[2] === '--equation';
const base = followup ? undefined : process.argv[2];
const model = 'gpt-6-luna';
const initial = base ? load(base + '/checks/wire.json') : {};
const labels = base ? load(base + '/checks/labels.json') : {};
const terms = base ? load(base + '/checks/terms.json') : {};
const words = Object.fromEntries(Object.entries(labels).map(([k, v]) => [v, terms[k]]));
const cases = [],
  checks = {};
const pre = notes => (Object.keys(notes).length ? JSON.stringify({ lookupDescriptions: notes }) + '\n' : '');
async function capture(t, group, answer, past) {
  const { initial: first, final, observed, notes, full } = await turn(t);
  const noNote = await serialize(final, model);
  const textLine = render(notes, parse.field, 'nestedOriginal');
  const allLine = pre(full);
  const inputs = { main: '', fields: textLine, full: allLine };
  const byField = {};
  if (initial[t.name]) {
    for (const [name, defs] of Object.entries(notes)) {
      byField[name] = Object.fromEntries(Object.entries(defs).map(([field, desc]) => [field, words[desc]]));
    }
    inputs.terms = pre(byField);
    assert.equal(digest(first), initial[t.name].initial);
    assert.equal(digest(final), initial[t.name].final);
  }
  const hashes = {};
  for (const [mode, line] of Object.entries(inputs)) {
    const changed = insert(final, line);
    const wire = await serialize(changed, model);
    const manual = structuredClone(noNote);
    user(manual).text = line + t.q;
    assert.deepEqual(wire, manual);
    hashes[mode] = digest(wire);
    if (initial[t.name]) assert.equal(hashes[mode], initial[t.name].modes[mode]);
  }
  if (past) {
    assert.deepEqual(observed, past.observed);
    assert.equal(hashes.fields, past.meta.text.id);
    assert.equal(past.meta.text.pre + '\n', textLine);
  }
  const props = Object.fromEntries(
    Object.entries(notes).map(([name, columns]) => [
      name,
      { properties: Object.fromEntries(Object.entries(columns).map(([k, description]) => [k, { description }])) },
    ]),
  );
  const toolCalls = noNote.input.filter(t => t.type === 'function_call');
  const results = noNote.input.filter(t => t.type === 'function_call_output');
  assert.equal(results.length, observed.length);
  for (const [i, result] of results.entries()) {
    const [name, key] = observed[i];
    assert.equal(result.call_id, toolCalls[i].call_id);
    assert.equal(name, toolCalls[i].name);
    assert.equal(key, JSON.parse(toolCalls[i].arguments).id);
    assert.deepEqual(JSON.parse(result.output), t.tools[name].rows.find(x => x.id === key).value);
  }
  checks[t.name] = hashes;
  cases.push({ id: t.name, group, base: noNote, visible: props, full, words: byField, hashes, gold: answer });
}
if (base) {
  for (const suffix of ['automatic', 'automatic/general']) {
    const path = base + '/' + suffix;
    const answers = load(path + '/answers.json');
    const wire = load(path + '/wire.json');
    for (const t of load(path + '/stimuli.json')) {
      const group = suffix === 'automatic' ? (t.group === 'natural' ? 'price' : 'business') : 'extra';
      await capture(t, group, answers[t.name], wire[t.name]);
    }
  }
}
if (followup) {
  for (const x of load('dist/inputs.json')) {
    if (x.group === 'fresh' || x.gold.family === 'workshop')
      cases.push({ ...x, group: x.group === 'fresh' ? 'repeat' : 'cord' });
  }
  const { additional } = await import('./next.mjs');
  for (const t of additional) await capture(t, t.group, t.gold);
} else for (const t of fresh) await capture(t, 'fresh', t.gold);
const file = followup ? 'equation-inputs' : base ? 'inputs' : 'fresh-inputs';
writeFileSync('dist/' + file + '.json', JSON.stringify(cases) + '\n');
console.log({
  cases: cases.length,
  reads: cases.reduce((s, c) => s + c.base.input.filter(t => t.type === 'function_call_output').length, 0),
  replayedControls: Object.keys(initial).filter(k => checks[k]).length * 4,
  wireHashes: digest(checks),
});
