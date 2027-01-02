import { trace } from './trace.mjs';
import { appendFileSync } from 'node:fs';
const record = globalThis.recordSize;
globalThis.recordSize = (options, ...flags) => {
  record(options, ...flags);
  const row = trace.getStore()?.at(-1);
  if (row) appendFileSync('../../../dist/preflight.jsonl', JSON.stringify([row.hash, options]) + '\n');
};
