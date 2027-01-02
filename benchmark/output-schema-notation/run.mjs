import { gunzipSync } from 'node:zlib';
import { arms } from './format.mjs';
import { fixtures } from './fixtures.mjs';
import { run } from './turn.mjs';
import { appendFileSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const [phase, mode] = process.argv.slice(2);
assert(['pilot', 'main'].includes(phase));
const models = ['gpt-6-luna'];
const items = fixtures();
const queue = [];
for (const model of models)
  for (let rep = 1; rep <= 3; rep++) {
    const selected =
      phase === 'pilot' ? [items[8], items[110], items[160], items.at(-1)] : items.filter(t => rep === 1 || t.exp <= 3);
    if (phase === 'pilot' && rep > 1) break;
    for (let i = 0; i < selected.length; i++) {
      const task = selected[(i * 37 + rep * 7) % selected.length];
      for (let j = 0; j < 5; j++) {
        const arm = arms[(i + rep + j) % 5];
        queue.push({ model, arm, rep, task, id: [model, task.key, rep, arm].join('/') });
      }
    }
  }
assert.equal(new Set(queue.map(t => t.id)).size, queue.length);
const hash = createHash('sha256');
const core = '../../node_modules/@agent-inside/core/dist/';
for (const file of [
  'protocol.md',
  'legacy.json.gz',
  'fixtures.mjs',
  'format.mjs',
  'turn.mjs',
  'run.mjs',
  '../../package-lock.json',
  ...readdirSync(core, { recursive: true })
    .filter(f => /\.(js|wasm)$/.test(f))
    .sort()
    .map(f => core + f),
])
  hash.update(readFileSync(file));
const plan = JSON.stringify({ sha256: hash.digest('hex'), node: process.version, queue: queue.map(t => t.id) });
const path = 'results/' + phase + '.plan.json';
if (mode === '--freeze') {
  writeFileSync(path, plan, { flag: 'wx' });
}
assert.equal(readFileSync(path, 'utf8'), plan, 'Run differs from frozen protocol');
const out = 'results/raw/' + phase + '.jsonl';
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
  const child = spawn(process.execPath, ['../../benchmark/chatgpt.mjs', ...models], {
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
      append('results/raw/' + phase + '.interruptions.jsonl', { id, at: new Date(), limited, wait, attempt });
      if (limited) throw Error('ChatGPT usage limit reached');
      next = Math.max(next, Date.now() + wait * 1000);
      console.log('HTTP 429', wait);
      continue;
    }
    if ([502, 503, 504].includes(res.status) && attempt < 3) {
      append('results/raw/' + phase + '.interruptions.jsonl', { id, at: new Date(), status: res.status, attempt });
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
    const { id, model, arm, rep, task } = pending.shift();
    const steps = [];
    try {
      const started = new Date();
      const row = await run(task, arm, model, body => request(body, id), steps);
      append(out, {
        id,
        model,
        arm,
        rep,
        started,
        key: task.key,
        exp: task.exp,
        cluster: task.cluster,
        domain: task.domain,
        kind: task.kind,
        tools: task.defs.length,
        needs: task.needs,
        expected: task.expected,
        ...row,
      });
      done.add(id);
      if (done.size % 24 === 0) console.log(new Date(), done.size);
    } catch (e) {
      stop = true;
      append('results/raw/' + phase + '.interruptions.jsonl', {
        id,
        at: new Date(),
        steps,
        message: e.message.slice(0, 100),
      });
      console.error(id, e.message);
      process.exitCode = 1;
    }
  }
}
try {
  await Promise.all(Array.from({ length: 4 }, worker));
} finally {
  conn.socket.destroy();
}
