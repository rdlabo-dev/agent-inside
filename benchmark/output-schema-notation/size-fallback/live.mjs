import { run } from './study.mjs';
import { appendFileSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { hash } from './trace.mjs';
import assert from 'node:assert/strict';
const [phase, mode] = process.argv.slice(2);
assert(['pilot', 'main', 'terra'].includes(phase));
const model = phase === 'terra' ? 'gpt-6.1-terra' : 'gpt-6-luna';
const queue = [];
const catalog = JSON.parse(gunzipSync(readFileSync('results/raw/catalog.json.gz')));
for (const rep of phase === 'main' ? [1, 2] : [1])
  for (const group of phase === 'pilot' ? [1, 11, 16] : [1, 2, 3, 4, 8, 11, 14, 15, 16])
    for (const i of phase === 'pilot' ? [1] : phase === 'terra' ? [2] : [2, 3]) {
      const rows = catalog.filter(r => r.group === group && r.i === i);
      assert.equal(rows[0].log.at(-1).kind, 'none');
      assert.equal(rows[1].log.at(-1).kind, 'E');
      assert.equal(rows[1].wire === rows[2].wire, group < 15);
      const order = group < 15 ? ['A', 'B'] : ['A', 'B', 'C'];
      const k = (rep + group + i) % order.length;
      for (const arm of order.slice(k).concat(order.slice(0, k)))
        queue.push({ id: [group, i, rep, arm].join('-'), arm, model, group, i, rep, count: 50 });
    }
const models = [model];
const freeze = JSON.stringify({
  queue,
  hash: hash(
    [
      'study.mjs',
      'trace.mjs',
      'live.mjs',
      'patch.py',
      'normalize.rs',
      'protocol.md',
      'results/raw/catalog.json.gz',
    ].map(f => readFileSync(f).toString('base64')),
  ),
});
const path = 'results/' + phase + '.json';
if (mode === '--freeze') writeFileSync(path, freeze, { flag: 'wx' });
const archived = JSON.parse(readFileSync(path));
assert.deepEqual(archived.queue, queue);
if (mode === '--live') assert.equal(archived.hash, JSON.parse(freeze).hash);
else if (archived.hash !== JSON.parse(freeze).hash) {
  const measured = JSON.parse(gunzipSync(readFileSync('results/raw/measured-source.json.gz')));
  assert.equal(
    archived.hash,
    hash([
      ...Object.values(measured).map(text => Buffer.from(text).toString('base64')),
      readFileSync('results/raw/catalog.json.gz').toString('base64'),
    ]),
  );
}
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
      if (done.size % 10 === 0) console.log(new Date(), done.size);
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
