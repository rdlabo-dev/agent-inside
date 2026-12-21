// Offline by default. A caller-supplied adapter owns credentials, metering,
// deadlines and the two provider connections. Do not give it the answer key.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as reservation from './reservation.mjs';
import * as screen from './screen.mjs';
import * as outcome from './outcome.mjs';
import * as catalog from './catalog.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || !['--live', '--baseline'].includes(args[0]) || !args[1])) {
  throw Error('Expected --baseline <scripted JSONL>, --live <metered adapter path> or no arguments');
}
const adapter = args[0] === '--live' ? await import(pathToFileURL(args[1]).href) : undefined;
const baseline = args[0] === '--baseline' ? readFileSync(args[1], 'utf8').trim().split('\n') : undefined;

// Compare business records, including key reuse, independently of elapsed time and generated IDs.
function comparable(line, keys) {
  const { ms, ...row } = JSON.parse(line);
  assert.equal(row.mode, 'scripted');
  if (row.suite === 'outcome') {
    row.writes = row.writes.map(({ key, ...fields }) => {
      assert.ok(typeof key === 'string' && key.trim());
      if (!keys.has(key)) keys.set(key, keys.size);
      return { ...fields, key: keys.get(key) };
    });
  }
  return row;
}
const previousKeys = new Map(),
  currentKeys = new Map();
const channels = ['workers', 'sdk'];
for (const [suite, group] of Object.entries({ reservation, screen, outcome, catalog })) {
  for (const [index, id] of group.scenarios.entries()) {
    for (const channel of index % 2 ? channels.toReversed() : channels) {
      const key = { suite, id, channel };
      const session = adapter && (await adapter.connect(key));
      try {
        const live = session?.connection;
        if (adapter && !(channel === 'workers' ? live?.model : live?.provider))
          throw Error('Expected an explicit provider connection');
        const start = performance.now();
        let row;
        try {
          row = await group.run(id, channel, live);
        } catch (error) {
          if (!adapter) throw error;
          row = { ...key, ok: false, failure: error.name };
        }
        const ms = Math.round(performance.now() - start);
        const measurement = await session?.settle();
        if (measurement?.failure) row.ok = false;
        const result = JSON.stringify({ ...row, suite, mode: adapter ? 'live' : 'scripted', ms, measurement });
        if (baseline) {
          assert.ok(baseline.length, 'Missing baseline row for ' + JSON.stringify(key));
          assert.deepEqual(
            comparable(result, currentKeys),
            comparable(baseline.shift(), previousKeys),
            JSON.stringify(key),
          );
        }
        console.log(result);
        if (!row.ok && !adapter) process.exitCode = 1;
      } finally {
        await session?.close();
      }
    }
  }
}
if (baseline) assert.equal(baseline.length, 0, 'Unused baseline rows');
