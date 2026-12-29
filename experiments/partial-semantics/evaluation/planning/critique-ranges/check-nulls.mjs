// Apply the sensitivity change only to a fresh temporary copy. No change to the measured strategy.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { make } from '../confirmation/build.mjs';
import { translated } from '../prototype/decisions.mjs';
import { evaluatePlan as original } from '../prototype/executor.mjs';
import { analyze } from './audit.mjs';

const temp = mkdtempSync(join(tmpdir(), 'planning-nulls-'));
try {
  const cwd = join(temp, 'evaluation', 'planning');
  const target = join(cwd, 'prototype', 'executor.mjs');
  mkdirSync(join(cwd, 'prototype'), { recursive: true });
  mkdirSync(join(temp, 'dist'));
  copyFileSync(new URL('../prototype/executor.mjs', import.meta.url), target);
  copyFileSync(new URL('../../../dist/plan.wasm', import.meta.url), join(temp, 'dist', 'plan.wasm'));
  execFileSync('git', ['apply', '-'], { cwd, input: readFileSync(new URL('nullable.patch', import.meta.url)) });
  const { evaluatePlan } = await import(pathToFileURL(target));
  const data = make();
  const before = analyze(data, translated, original).summary[0];
  const after = analyze(data, translated, evaluatePlan).summary[0];
  assert.equal(before.original_ok, 156);
  assert.equal(after.original_ok, 160);
  console.log('Matching supplied plans on original inputs', before.original_ok, '→', after.original_ok);
  check(evaluatePlan);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

function check(evaluatePlan) {
  const line = { id: ['string', 'Key'], flag: ['boolean?', 'Flag'], amount: ['number?', 'Amount'] };
  const spec = { output: { rows: [line, 'All rows'], complete: ['boolean', 'Complete'] } };
  const plan = { id: 'id', list: 'rows', complete: 'complete', aggregate: ['count'], render: 'scalar' };
  const condition = ['flag', 'eq', true],
    threshold = ['amount', 'gte', 3];
  function calculate(row, changes = {}, others = [], def = spec) {
    return evaluatePlan({ ...plan, where: [condition, threshold], ...changes }, def, {
      rows: [row, ...others],
      complete: true,
    });
  }
  let count = 0;
  for (const logic of ['and', 'or'])
    for (const a of [true, false, null])
      for (const n of [1, 3, null])
        for (const reverse of [false, true])
          for (const neg of [false, true]) {
            const row = { id: 'x', flag: a, amount: n };
            const where = [condition, ['amount', neg ? '!lt' : 'gte', 3]];
            if (reverse) where.reverse();
            const answers = new Set();
            for (const b of a === null ? [true, false] : [a])
              for (const k of n === null ? [1, 3] : [n]) answers.add(logic === 'and' ? b && k >= 3 : b || k >= 3);
            const out = calculate(row, { logic, where });
            if (answers.size === 1) assert.equal(out.text, answers.has(true) ? '1' : '0');
            else assert.equal(out.state, 'evidence');
            count++;
          }
  const row = { id: 'x', flag: true, amount: null };
  const missing = { ...row };
  delete missing.amount;
  const rejects = [
    calculate(missing, { logic: 'or' }),
    calculate({ ...row, id: null }, { logic: 'or' }),
    calculate({ ...row, amount: '3' }, { logic: 'or' }),
    calculate(row, { logic: 'or', aggregate: ['sum', 'amount'] }),
    calculate(row, { logic: 'or', sort: ['amount', 'asc'] }),
    calculate(row, { logic: 'or', distinct: true }, [{ ...row, amount: 1 }]),
    calculate(row, { logic: 'or' }, [], {
      output: { ...spec.output, rows: [{ ...line, amount: ['number', 'Amount'] }, 'rows'] },
    }),
    calculate(row, { logic: 'or', aggregate: undefined, render: 'list', select: ['amount'] }),
  ];
  for (const test of rejects) assert.equal(test.state, 'evidence');
  console.log(count, 'truth cases', rejects.length, 'rejections');
}
