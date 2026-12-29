// Post-hoc counterexample. Hold the plan, original tools, call and receipt fixed.
// Only the user's requested output changes. No tool or model is invoked.
import assert from 'node:assert/strict';
import { make } from '../confirmation/build.mjs';
import { policy } from '../prototype/decisions.mjs';

function reply(t, text, evidence, field) {
  const { name, args, value } = evidence;
  const trace = { proposals: [] };
  const decide = policy({ variant: 'B4', execution: 'E3' }, t.tools, trace);
  const input = [{ role: 'user', content: text }];
  const tools = Object.entries(t.tools).map(([name, d]) => ({
    name,
    parameters: { properties: structuredClone(d.input) },
  }));
  const first = decide({ input, tools }, [], []);
  const planned = { ...args, _plan: { p: [field], r: 'scalar' } };
  const [call] = first.after({
    output: [{ type: 'function_call', name, call_id: 'one', arguments: JSON.stringify(planned) }],
  }).output;
  assert.deepEqual(JSON.parse(call.arguments), args);
  trace.proposals.push({ name, args });
  const receipt = { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(value) };
  return decide({ tools, input: [...input, call, receipt] }, [{ name, args, value, decision: 'read' }], []);
}

const { cases, gold } = make();
let pairs = 0,
  sameAnswer = 0,
  exactKey = 0,
  exactArea = 0;
for (const t of cases.filter(t => t.kind === 'join')) {
  const [name, field] = t.sem.link.bindings[0];
  const evidence = t.store.find(x => x.name === name);
  const { item } = evidence.args;
  const short = {
    en: `For item ${item}, return only the duty roster's "${field}" key.`,
    ja: `${item} の当番表から「${field}」のキーだけを返してください。`,
    zh: `请只返回 ${item} 值班表中“${field}”的人员键。`,
    es: `Devuelve solo la clave «${field}» del turno del ítem ${item}.`,
  }[t.lang];
  const key = reply(t, short, evidence, field);
  const area = reply(t, t.q, evidence, field);
  assert.equal(gold[t.uid].paths[0].length, 3);
  assert.notEqual(evidence.value[field], gold[t.uid].answer);
  pairs++;
  sameAnswer += Number(key.local === 'answer' && area.local === 'answer' && key.text === area.text);
  exactKey += Number(key.text === evidence.value[field]);
  exactArea += Number(area.text === gold[t.uid].answer);
}
console.log({ pairs, sameAnswer, exactKey, exactArea });
if (process.argv.includes('--check')) assert.equal(sameAnswer, 0, 'A valid scalar can be only the first step.');
