import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { inputs } from './g1.mjs';
import { prompts } from '../scope/probe.mjs';
import { trials, contrasts } from './analyze-g1.mjs';

test('original wire inputs are byte identical to export and never carry labels', () => {
  const exported = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../scope/probe.mjs', import.meta.url)), 'export'],
    { encoding: 'utf8', maxBuffer: 8_000_000 },
  );
  assert.equal(exported.status, 0);
  assert.equal(
    inputs(false)
      .map(r => JSON.stringify(r) + '\n')
      .join(''),
    exported.stdout,
  );
  const localized = inputs(true);
  for (const [i, r] of inputs(false).entries()) {
    const alt = localized[i];
    assert.equal(alt.id, r.id);
    assert.deepEqual(alt.input.split('\n').slice(1, -1), r.input.split('\n').slice(1, -1));
  }
});

test('independent possible-world checks include negative questions and correct U', () => {
  const dir = mkdtempSync(join(tmpdir(), 'g1-check-'));
  try {
    const path = join(dir, 'input.jsonl');
    writeFileSync(
      path,
      [...prompts()]
        .map(({ id, gold }) => JSON.stringify({ id, answer: gold, inputTokens: 1, outputTokens: 1, ms: 1 }))
        .join('\n'),
    );
    const rows = trials(path, 'test');
    assert.equal(rows.length, 4320);
    assert.equal(contrasts(rows).length, 3 * rows.length);
    for (const r of rows) {
      const pattern = r.caseId.split('/')[2];
      const outcomes = new Set();
      for (let i = 0; i < 8; i++) {
        const s = i.toString(2).padStart(3, '0');
        if ([...s].some((v, j) => pattern[j] !== '?' && v !== pattern[j])) continue;
        const n = [...s].filter(x => x === '1').length;
        outcomes.add({ all: n === 3, some: n > 0, none: n === 0, one: n === 1, binding: s.startsWith('10') }[r.task]);
      }
      assert.equal(r.answer, outcomes.size === 2 ? 'U' : outcomes.has(true) ? 'T' : 'F');
      assert.equal(r.success, true);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the secondary symbol audit excludes words and counts unsupported leading answers', async () => {
  const { audit } = await import('./format-audit.mjs');
  const row = [...prompts()].find(p => p.gold === 'U');
  const [result] = audit(
    ['U', 'Unknown', 'U. possible', 'T — certain', 'Fuzzy'].map(answer => ({
      id: row.id,
      arm: 'text-name-base',
      lang: 'en',
      panel: 'test',
      answer,
      success: answer === 'U',
    })),
  );
  assert.equal(result.strict, 1);
  assert.equal(result.invalid, 4);
  assert.equal(result.leading, 2);
  assert.equal(result.leadingOverclaim, 1);
});
