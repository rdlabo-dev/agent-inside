import { run } from './study.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const report = [];
for (const phase of ['pilot', 'main', 'terra']) {
  const rows = gunzipSync(readFileSync('results/raw/' + phase + '.jsonl.gz'))
    .toString()
    .trim()
    .split('\n')
    .map(JSON.parse);
  let requests = 0;
  for (const row of rows) {
    const steps = [];
    const replay = await run(
      row,
      async body => {
        const s = row.steps[steps.length];
        assert.deepEqual(body, s.body);
        requests++;
        const output = s.proposals.length
          ? s.proposals.map(([name, args], i) => ({
              type: 'function_call',
              name,
              arguments: args,
              id: 'fc_' + i,
              call_id: 'call_' + i,
              status: 'completed',
            }))
          : [
              {
                type: 'message',
                id: 'msg_test',
                status: 'completed',
                role: 'assistant',
                content: [{ type: 'output_text', text: row.answer ?? 'OK', annotations: [] }],
              },
            ];
        return {
          model: row.model,
          id: 'resp_r',
          status: 'completed',
          created_at: 1,
          usage: { input_tokens: s.input, output_tokens: s.output, total_tokens: s.input + s.output },
          output,
        };
      },
      steps,
    );
    assert.deepEqual(replay.log, row.log);
    assert.deepEqual(replay.calls, row.calls);
    assert.equal(replay.steps.length, row.steps.length);
    assert.equal(replay.success, row.success);
  }
  report.push({ phase, trials: rows.length, requests });
}
writeFileSync('results/replay.json', JSON.stringify(report, null, 2) + '\n');
console.log(report);
