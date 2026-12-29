import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cases, decide, evaluate, prompts, score } from './probe.mjs';

test('an observed counterexample can settle a partial read', () => {
  assert.equal(decide('all', '0??'), 'F');
  assert.equal(decide('some', '1??'), 'T');
  assert.equal(decide('none', '0??'), 'U');
  assert.equal(decide('one', '11?'), 'F');
  assert.equal(decide('one', '10?'), 'U');
  assert.equal(decide('one', '100'), 'T');
  for (const value of ['1', '10x', null, '0000']) {
    assert.equal(decide('one', value), 'unsupported');
  }
});

test('count bounds agree with exhaustive completion, including unknowns', () => {
  const rows = [...cases()];
  assert.equal(rows.length, 1080);
  for (const row of rows) {
    if (row.op) assert.equal(evaluate(row, 'bounds'), row.gold);
    const expected = row.form === 'literal' ? row.gold : 'unsupported';
    assert.equal(evaluate(row, 'literal'), expected);
  }
  assert.ok(rows.some(r => !r.op && evaluate(r, 'substring') !== 'unsupported'));
});

test('matched prompts retain facts under order reversal', () => {
  const rows = [...prompts()];
  assert.equal(new Set(rows.map(r => r.id)).size, 4320);
  for (let i = 0; i < rows.length; i += 8) {
    const block = rows.slice(i, i + 8);
    assert.equal(new Set(block.map(r => r.gold)).size, 1);
    for (let j = 0; j < 8; j += 2) {
      const lines = block[j].input.split('\n');
      assert.equal(lines.length, 8);
      lines.splice(4, 3, ...lines.slice(4, 7).reverse());
      assert.equal(lines.join('\n'), block[j + 1].input);
    }
  }
});

test('scoring preserves missing, invalid, duplicate and unsupported claims', t => {
  const dir = mkdtempSync(join(tmpdir(), 'scope-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'responses');
  const rows = [...prompts()].filter(r => r.gold === 'U').slice(0, 2);
  const lines = rows.map(({ id }, i) =>
    JSON.stringify({
      id,
      answer: i ? 'F' : 'maybe',
      inputTokens: 18,
      outputTokens: 1,
      ms: 4,
    }),
  );
  writeFileSync(path, lines.join('\n'));
  const groups = Object.values(score(path));
  const total = key => groups.reduce((n, row) => n + row[key], 0);
  assert.equal(total('missing'), 4318);
  assert.equal(total('invalid'), 1);
  assert.equal(total('overclaim'), 1);
  assert.equal(total('inputTokens'), 36);
  writeFileSync(path, [lines[0], lines[0]].join('\n'));
  assert.throws(() => score(path), /duplicate/);
});
