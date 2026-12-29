// Opt in explicitly. Use the existing six-worker local ChatGPT relay.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { model, plan } from './first.mjs';
import { renderingPlan, historyPlan } from './rendering.mjs';

const [, , command, path, runner] = process.argv;
if (!['smoke', 'run', 'rendering', 'history'].includes(command) || !path || !runner)
  throw Error('Expected smoke|run|rendering|history FILE RELAY_MODULE');
const { run, read, decode } = await import(pathToFileURL(runner));
const queue =
  command === 'rendering' ? (await renderingPlan()).fresh : command === 'history' ? await historyPlan() : await plan();
const seen = read(path);
assert.equal(new Set(seen.map(r => r.id)).size, seen.length);
for (const row of seen)
  assert.ok(
    queue.some(j => j.id === row.id),
    'Unrecognized request in output',
  );
let active = 0,
  peak = 0;
async function execute({ body }, send) {
  const started = Date.now();
  active++;
  peak = Math.max(peak, active);
  try {
    const response = await send(body);
    const calls = response.output
      .filter(r => r.type === 'function_call')
      .map(({ name, arguments: args }) => ({ name, arguments: args }));
    const other = response.output
      .filter(r => !['function_call', 'message', 'reasoning'].includes(r.type))
      .map(r => r.type);
    return { ...decode(response), started, status: response.status, calls, other };
  } finally {
    active--;
  }
}

const selected = command === 'smoke' ? queue.slice(0, 6) : queue;
await run(model, selected, path, execute);
const all = read(path);
console.log(JSON.stringify({ peak, requests: all.length, complete: all.filter(r => r.status === 'completed').length }));
