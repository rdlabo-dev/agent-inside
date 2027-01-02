import { run } from './agent.mjs';
import { plan, queue as schedule, hash } from './design.mjs';
import { appendFileSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const [phase, mode] = process.argv.slice(2);
const rows = plan(phase),
  queue = schedule(rows);
const models = [...new Set(queue.map(j => j.model))];
const files = [
  'run.mjs',
  'design.mjs',
  'agent.mjs',
  '../turn.mjs',
  '../fixtures.mjs',
  '../format.mjs',
  '../../../package-lock.json',
  '../../../node_modules/@agent-inside/core/dist/turn_bg.wasm',
  ...(phase === 'pilot' ? [] : ['protocol.md']),
];
const freeze = JSON.stringify({
  node: process.version,
  source: hash(files.map(f => readFileSync(f).toString('base64'))),
  jobs: rows.map(({ task, ...r }) => ({
    ...r,
    taskHash: hash([
      task.question,
      task.needs,
      task.expected,
      task.defs.map(d => [d.name, d.description, d.schema, d.result, d.input, d.inputType]),
    ]),
  })),
  queue: queue.map(r => r.id),
});
const path = 'results/' + phase + '.json';
if (mode === '--freeze') writeFileSync(path, freeze, { flag: 'wx' });
assert(readFileSync(path, 'utf8') === freeze, 'Frozen plan mismatch');
const out = 'results/' + phase + '.jsonl';
const archive = out + '.gz';
assert(!(existsSync(out) && existsSync(archive)), 'Keep just one raw log per phase');
const content = existsSync(archive)
  ? gunzipSync(readFileSync(archive)).toString()
  : existsSync(out)
    ? readFileSync(out, 'utf8')
    : '';
const previous = content.split('\n').filter(Boolean).map(JSON.parse);
const done = new Set(previous.map(r => r.id));
assert.equal(done.size, previous.length);
const pending = queue.filter(t => !done.has(t.id));
assert.equal(pending.length + done.size, queue.length);
console.log({ phase, total: queue.length, remaining: pending.length });
if (mode !== '--live' || !pending.length) process.exit();
assert(!existsSync(archive), 'Expand partial log before resuming');
async function session() {
  if (process.env.RELAY) return (await import(process.env.RELAY)).connectSession(models);
  const { spawn } = await import('node:child_process');
  const { createInterface } = await import('node:readline');
  const child = spawn(process.execPath, ['../../../benchmark/chatgpt.mjs', ...models], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  for await (const line of createInterface({ input: child.stdout }))
    return { details: JSON.parse(line), socket: { destroy: () => child.kill() } };
  throw Error('Sign-in failed');
}
const conn = await session();
assert(conn, 'Start benchmark relay');
const { base, key } = conn.details;
let stop = false;
function append(file, row) {
  appendFileSync(file, JSON.stringify(row) + '\n');
}
let next = 0;
async function request(body, id) {
  for (let attempt = 0; attempt < 4; attempt++) {
    while (Date.now() < next) await new Promise(resolve => setTimeout(resolve, next - Date.now()));
    if (stop) throw Error('Paused');
    next = Date.now() + 800;
    const res = await fetch(base + '/responses', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
      redirect: 'error',
    });

    if (res.status === 429) {
      const limited = (await res.text()).includes('usage limit reached');
      const wait = Math.max(Number(res.headers.get('retry-after') || 0), 65 * (attempt + 1));
      append('results/' + phase + '.interruptions.jsonl', { id, at: new Date(), limited, wait, attempt });
      if (limited) throw Error('ChatGPT usage limit reached');
      next = Math.max(next, Date.now() + wait * 1000);
      console.log('HTTP 429', wait);
      continue;
    }
    if ([502, 503, 504].includes(res.status) && attempt < 3) {
      append('results/' + phase + '.interruptions.jsonl', { id, at: new Date(), status: res.status, attempt });
      await res.body?.cancel();
      await new Promise(resolve => setTimeout(resolve, 5000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw Error('HTTP ' + res.status);
    return res.json();
  }
  throw Error('Repeated HTTP 429');
}
async function worker() {
  while (!stop && pending.length) {
    const job = pending.shift(),
      steps = [];
    try {
      const row = await run(job, body => request(body, job.id), steps);
      append(out, row);
      done.add(job.id);
      if (done.size % 100 === 0) console.log(new Date(), done.size);
    } catch (e) {
      stop = true;
      append('results/' + phase + '.interruptions.jsonl', {
        id: job.id,
        at: new Date(),
        steps,
        error: e.name,
        message: e.message.slice(0, 100),
      });
      console.error(job.id, e.message.slice(0, 250));
      process.exitCode = 1;
    }
  }
}
try {
  await Promise.all(Array.from({ length: 4 }, worker));
} finally {
  conn.socket.destroy();
}
