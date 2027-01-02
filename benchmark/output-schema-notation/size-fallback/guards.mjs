import { sdk, trace } from './trace.mjs';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const results = [];
for (const arm of 'ABC') {
  const { createAgent, tool } = await sdk(arm);
  for (const kind of ['permission', 'conversion', 'invalid-output', 'no-hint', 'unsupported']) {
    let enabled = true,
      send = 0,
      exec = 0,
      conversions = 0,
      checks = 0;
    const log = [];
    const outputSchema = {
      '~standard': {
        version: 1,
        vendor: 'probe',
        validate(value) {
          return typeof value === 'string' ? { value } : { issues: [{ message: 'not text' }] };
        },
        jsonSchema: {
          output() {
            if (kind === 'conversion' && ++conversions > 1) throw Error('nonrepeatable converter');
            if (kind === 'no-hint') return {};
            return kind === 'unsupported'
              ? { type: 'string', enum: ['A', 'B'], description: 'x'.repeat(70000) }
              : { type: 'string', description: 'x'.repeat(70000) };
          },
        },
      },
    };
    const lookup = tool({
      description: 'Find status',
      enabled: () => enabled,
      inputSchema: z.object({}),
      outputSchema,
      execute() {
        exec++;
        return 42;
      },
    });
    const agent = createAgent({
      tools: { lookup },
      plugins: [
        {
          id: 'guard',
          hooks: {
            beforeGenerate() {
              checks++;
              if (kind === 'permission') enabled = false;
            },
          },
        },
      ],
      model: {
        async doGenerate(o) {
          send++;
          if (kind === 'no-hint' || kind === 'unsupported') assert.equal(o.tools[0].description, 'Find status');
          if (kind === 'invalid-output' && send === 1)
            return {
              content: [{ type: 'tool-call', toolName: 'lookup', toolCallId: 'test', input: '{}' }],
              finishReason: { unified: 'tool-calls' },
            };
          return { content: [{ type: 'text', text: 'OK' }], finishReason: { unified: 'stop' } };
        },
      },
    });
    let error;
    try {
      await trace.run(log, () => agent.run('Find status'));
    } catch (e) {
      error = e.reason ?? e.message;
    }
    results.push({ arm, kind, send, exec, checks, error, bytes: log.map(l => l.bytes) });
    if (kind === 'permission') {
      assert.equal(send, 0);
      assert.equal(exec, 0);
    }
    if (kind === 'invalid-output') assert(error && exec === 1);
    if (['unsupported', 'no-hint'].includes(kind)) assert.equal(send, 1);
    if (kind === 'conversion') {
      assert.equal(send, 1);
      assert.equal(conversions, 1);
    }
  }
}
writeFileSync('results/guards.json', JSON.stringify(results, null, 2) + '\n');
