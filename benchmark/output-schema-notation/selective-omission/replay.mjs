import { capture, sdks, fixtures, size } from './harness.mjs';
import { run, taskOf } from '../size-fallback/study.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { z } from 'zod';
globalThis.fetch = () => assert.fail('offline only');
const rows = [],
  tokens = [];
function record(panel, id, arm, log, requirements, index, next) {
  const full = log[0],
    end = log.at(-1);
  const kept = end.tools.filter(t => t.description.includes('\nOutput: ')).map(t => t.name);
  const dropped = full.tools.map(t => t.name).filter(n => !kept.includes(n));
  rows.push({
    panel,
    id,
    arm,
    index,
    next,
    requirements,
    kept,
    dropped,
    initial: size(full),
    final: size(end),
    checks: log.map(size),
    reads: end.prompt.filter(m => m.role === 'tool' && m.content[0].toolCallId.startsWith('previous')).length,
  });
}
for (const stage of ['pilot', 'main', 'terra']) {
  const data = gunzipSync(readFileSync('../size-fallback/results/raw/' + stage + '.jsonl.gz'))
    .toString()
    .trim()
    .split('\n')
    .map(JSON.parse);
  for (const row of data)
    for (const arm of 'AD') {
      const steps = [],
        log = [];
      const task = taskOf(row.group, row.i, row.count);
      const replay = await capture.run(log, () =>
        run(
          { ...row, arm },
          async body => {
            const s = row.steps[steps.length];
            if (arm === 'A' && row.arm === 'A') assert.deepEqual(body, s.body);
            assert.deepEqual(
              body.input,
              s.body.input.filter(x => x.call_id !== 'previous0'),
            );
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
            const begin = log.findIndex(t => t.tools.length > 20);
            const checks = log.splice(begin);
            record(
              stage,
              row.id,
              arm,
              checks,
              task.needs,
              steps.length,
              s.proposals.map(x => x[0]),
            );
            if (stage === 'main')
              tokens.push({ id: row.id, arm, index: steps.length, body, used: row.calls.map(c => c.name) });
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
        ),
      );
      assert.equal(steps.length, row.steps.length);
      assert.deepEqual(replay.calls, row.calls);
    }
}
for (const n of [5, 10])
  for (const arm of 'AD') {
    const { tool, createAgent } = sdks[arm];
    const log = [];
    let step = 0;
    const tools = Object.fromEntries(
      Array.from({ length: 48 }, (_, i) => [
        'query' + i,
        tool({
          enabled: true,
          description: 'Read inventory',
          inputSchema: z.object({}),
          outputSchema: z.object({ report: z.string().describe('field'.repeat(212)) }),
          execute: () => ({ report: '品'.repeat(220) }),
        }),
      ]),
    );
    const agent = createAgent({
      tools,
      limits: { maxSteps: n + 1 },
      model: {
        async doGenerate() {
          const name = 'query' + step;
          record('repeat', n, arm, log.splice(0), step === n ? [] : [name], step, step === n ? [] : [name]);
          if (step++ === n) return { content: [{ type: 'text', text: 'OK' }], finishReason: { unified: 'stop' } };
          return {
            content: [{ type: 'tool-call', toolName: name, toolCallId: 'c' + step, input: '{}' }],
            finishReason: { unified: 'tool-calls' },
          };
        },
      },
    });
    await capture.run(log, () => agent.run('Check inventory'));
    assert.equal(step, n + 1);
  }
if (process.argv[2]) {
  const sim = JSON.parse(readFileSync(process.argv[2])).simulations[0];
  const code = readFileSync(process.argv[3], 'utf8');
  const constant = k =>
    code
      .split(k + ' = """')[1]
      .split('"""')[0]
      .trim();
  const instructions = constant('SYSTEM_PROMPT')
    .replace('{agent_instruction}', constant('AGENT_INSTRUCTION'))
    .replace('{domain_policy}', sim.policy);
  const defs = fixtures.find(c => c.key === 'en-retail').defs;
  const standard = (io, schema) => ({
    '~standard': {
      vendor: 'tau2',
      version: 1,
      jsonSchema: { [io]: () => schema },
      validate: z.json()['~standard'].validate,
    },
  });
  for (const arm of 'AD') {
    const { tool, createAgent, memoryStorage } = sdks[arm];
    const queue = sim.messages.slice(1),
      log = [],
      storage = memoryStorage();
    const tools = Object.fromEntries(
      defs.map(d => [
        d.name,
        tool({
          description: d.description,
          inputSchema: standard('input', d.input),
          outputSchema: standard('output', d.schema),
          execute() {
            const t = queue.shift();
            assert.equal(t.role, 'tool');
            return t.error ? { error: t.content } : t.content;
          },
        }),
      ]),
    );
    let step = 0,
      threadId;
    const agent = createAgent({
      tools,
      model: {
        async doGenerate() {
          const msg = queue.shift();
          assert.equal(msg.role, 'assistant');
          const calls = msg.tool_calls ?? [];
          record(
            'retail',
            'fixed',
            arm,
            log.splice(0),
            [],
            step++,
            calls.map(c => c.name),
          );
          return {
            content: calls.length
              ? calls.map(c => ({
                  type: 'tool-call',
                  toolName: c.name,
                  toolCallId: c.id,
                  input: JSON.stringify(c.arguments),
                }))
              : [{ type: 'text', text: msg.content }],
            finishReason: { unified: calls.length ? 'tool-calls' : 'stop' },
          };
        },
      },
    });
    while (queue.length > 1) {
      const user = queue.shift();
      assert.equal(user.role, 'user');
      const result = await capture.run(log, () => agent.run(user.content, { threadId, storage, instructions }));
      threadId = result.threadId;
    }
    console.log(
      arm,
      step,
      rows.filter(r => r.panel === 'retail' && r.arm === arm).map(r => r.dropped.length),
    );
  }
}
if (!process.argv[2]) {
  // Preserve the separately labelled, sanitized retail summary if the private trace is unavailable.
  const prior = JSON.parse(gunzipSync(readFileSync('results/raw/replay.json.gz')));
  rows.push(...prior.filter(r => r.panel === 'retail'));
}
for (const [name, data] of Object.entries({ replay: rows, wire: tokens }))
  writeFileSync('results/raw/' + name + '.json.gz', gzipSync(JSON.stringify(data)));
