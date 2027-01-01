import assert from 'node:assert/strict';
import { zeroProbe } from '@agent-inside/zero-probe';
import { calculate } from './tests/invoke.mts';

const probe = zeroProbe();
const question = 'Is Balance (g) zero?';
assert.deepEqual(calculate(probe, question, 'g', 'Balance (g)', ['0', '1']), ['g=0: true', 'g=0: false']);
assert.equal(calculate(probe, question, 'g', 'Mass (g)', ['0']), undefined);
