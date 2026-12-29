import { stock } from './stock.mjs';
import { recovery, denial } from './recovery.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmdirSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { jobs, challenge } from './study.mjs';

async function measure(cwd, prompt) {
  const start = performance.now();
  const child = spawn(
    'codex',
    [
      'exec',
      '--ignore-user-config',
      '--ephemeral',
      '--no-read-memories',
      '--no-subagents',
      '--web-search',
      'disabled',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--json',
      '-m',
      'gpt-6-luna',
      '--effort',
      'low',
      '-',
    ],
    { cwd, timeout: 90000, stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const done = new Promise((resolve, reject) => {
    child.on('close', resolve);
    child.on('error', reject);
  });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  child.stdout.setEncoding('utf8');
  let data = '';
  for await (const chunk of child.stdout) {
    data += chunk.toString();
  }
  const code = await done;
  const result = { ms: Math.round(performance.now() - start), code };
  for (const line of data.trim().split('\n').filter(Boolean)) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      result.error = 'event';
      continue;
    }
    if (e.type === 'turn.completed') result.usage = e.usage;
    if (e.type === 'item.completed') {
      if (e.item.type === 'agent_message') result.reply = e.item.text;
      else if (e.item.type !== 'reasoning') result.error = e.item.type;
    }
  }
  return result;
}
const panels = { schema: jobs, recovery, mutation: challenge, stock, denial };
const selected = process.argv[3] ?? 'schema';
if (!Object.hasOwn(panels, selected)) throw Error('Unknown panel');
const path = process.argv[2];
appendFileSync(path, '', { flag: 'wx' });
const cwd = mkdtempSync(tmpdir() + '/control606-');
try {
  for (const { id, key, prompt } of panels[selected]()) {
    if (!prompt) continue;
    const result = await measure(cwd, prompt);
    appendFileSync(path, JSON.stringify({ id, key, ...result }) + '\n');
    if (!result.usage) throw Error('Missing usage. Stop panel.');
  }
} finally {
  rmdirSync(cwd);
}
