import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { design } from './analyze-g1.mjs';
import { byType, changes } from './noise-types.mjs';
import { csv, interpret, probabilities, project, settings } from './noise.mjs';

function close(a, b) {
  return assert.ok(Math.abs(a - b) < 1e-10);
}

test('local interpretations agree with independent labels on every original G1 input', () => {
  assert.equal(design.size, 4320);
  for (const { task, states, gold } of design.values()) assert.equal(interpret(task, states).clean, gold);
  assert.deepEqual(interpret('binding', '1?1'), { clean: 'U', wrong: 'T' });
});

test('precision and recall hold exactly even with partial coverage and tied difficulty', () => {
  const rows = [{ hard: 3 }, { hard: 3 }, { hard: 1 }, { hard: 2 }];
  for (const [p, r] of settings)
    for (const hard of [false, true]) {
      const weights = probabilities(rows, p, r, hard);
      for (const w of weights) close(w.clean + w.wrong + w.fallback, 1);
      const clean = weights.reduce((n, w) => n + w.clean, 0);
      const wrong = weights.reduce((n, w) => n + w.wrong, 0);
      close(clean / (clean + wrong), p);
      close(clean / rows.length, r);
      close(weights[0].wrong, weights[1].wrong);
      close(weights[2].wrong, hard ? 0 : weights[0].wrong);
    }
});

test('fallback reuses the paired reply, charging its tokens and keeping any error', () => {
  const pair = {
    structure: 'binding',
    caseId: 'a',
    clean: 'U',
    wrong: 'T',
    gold: 'U',
    base: 'U',
    inputTokens: 10,
    outputTokens: 2,
    ms: 3,
  };
  const rows = [pair, { ...pair, caseId: 'b', base: 'F' }];
  const corrupt = project(rows, 0.8, 0.4, false, false);
  close(corrupt.newOverclaims, 0.1);
  close(corrupt.losses, 0.1);
  close(corrupt.gains, 0.4);
  close(corrupt.calls, 1);
  close(corrupt.uniformBreakEven, 0.5);
  const guarded = project(rows, 0.8, 0.4, false, true);
  close(guarded.losses, 0);
  close(guarded.success, 1.4);
  close(guarded.inputTokens, 12);
  close(guarded.outputTokens, 2.4);
});

test('single-error controls distinguish wrong local decisions from deferrals', () => {
  for (const split of ['dev', 'confirm']) {
    const pairs = [...changes(split)];
    for (const r of pairs) if (r.clean !== undefined) assert.equal(r.clean, r.gold, r.id);
    assert.ok(pairs.some(r => r.error === 'certainty' && r.gold === '?' && r.wrong === '50'));
    assert.ok(pairs.some(r => r.id.startsWith('R-') && r.clean && r.wrong === undefined));
    assert.ok(pairs.some(r => r.wrong === 'premature'));
    assert.equal(new Set(pairs.map(r => r.error)).size, 8);
  }
  assert.equal(csv([...byType()]) + '\n', readFileSync(new URL('noise-types.csv', import.meta.url), 'utf8'));
});
