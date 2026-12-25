import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('Python API names and text overrides survive edits to TypeScript prose', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'guides-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const path of ['docs/typescript', 'scripts/python-guides']) {
    cpSync(path, join(cwd, path), { recursive: true });
  }
  mkdirSync(join(cwd, 'docs/python'));
  const source = join(cwd, 'docs/typescript/README.md');
  const edited = readFileSync(source, 'utf8')
    .replace('`createAgent()`', 'the constructor `createAgent()`')
    .replace(/(<!-- text=readme-api-key -->\n).+/, '$1New TypeScript instructions');
  writeFileSync(source, edited);
  const generate = () => execFileSync(process.execPath, [resolve('scripts/guides.mjs')], { cwd, stdio: 'pipe' });
  generate();
  const result = readFileSync(join(cwd, 'docs/python/README.md'), 'utf8');
  assert.match(result, /the constructor `Agent`/);
  assert.match(result, /`AsyncOpenAI`/);
  assert.doesNotMatch(result, /createAgent|New TypeScript instructions|<!-- text=/);

  writeFileSync(source, edited.replace('text=readme-api-key', 'text=missing'));
  assert.throws(generate, /Missing Python block: text:missing/);
});
