import assert from 'node:assert/strict';
import { tables, booking, calls } from './tools.ts';
assert.deepEqual(await tables({ guests: 4 }), { times: ['19:00', '20:00'], totalJPY: 20000 });
await assert.rejects(tables({ guests: '4' }));
await assert.rejects(tables({ guests: 4, context: {} }));
assert.deepEqual(calls, [4]);
const context = { allowed: true };
assert.deepEqual(await booking({}, { context }), ['19:00']);
context.allowed = false;
await assert.rejects(booking({}, { context }));
import { tool } from '@agent-inside/core';
import { z } from 'zod';
const bad = tool({
  description: 'Invalid response',
  inputSchema: z.object({}),
  outputSchema: z.array(z.string()),
  execute: () => [123],
});
await assert.rejects(bad({}));
