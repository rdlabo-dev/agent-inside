import assert from 'node:assert/strict';
import { zeroProbe } from '@agent-inside/zero-probe';

const probe = zeroProbe();
const question = 'Is Balance (g) zero?';
assert.equal(probe.matchesField(question, 'g', 'Balance (g)'), true);
assert.equal(probe.matchesField(question, 'g', 'Mass (g)'), false);
