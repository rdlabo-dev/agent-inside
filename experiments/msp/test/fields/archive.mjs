// Import only the paired final-answer text control. Historical scores and
// judgments are not inputs to the portable meter.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const source = process.argv[2];
const events = [];
for (const file of ['tasks', 'natural']) {
  const lines = readFileSync(source + '/automatic/' + file + '.jsonl', 'utf8')
    .split('\n')
    .filter(Boolean);
  for (const line of lines) {
    const row = JSON.parse(line);
    if (!row.modes?.includes('text') || row.interruption) continue;
    const { name: id, rep, mode: hash, input, output, ms, reply, status } = row;
    assert.equal(input + output, row.tokens);
    events.push({ id, rep, hash, input, output, ms, reply, status });
  }
}
assert.equal(events.length, 88);
for (const event of events) console.log(JSON.stringify(event));
