import test from 'node:test';
import assert from 'node:assert/strict';
import { trace } from '@opentelemetry/api';
import { openTelemetry } from '@agent-inside/otel';

test('overlapping runs isolate parents and close every span despite telemetry failures', () => {
  const spans = [],
    times = [];
  const tracer = {
    startSpan(name, options, parent) {
      const span = {
        name,
        parent: trace.getSpan(parent),
        ended: 0,
        initial: { ...options.attributes },
        attributes: { ...options.attributes },
        setAttribute(k, v) {
          this.attributes[k] = v;
        },
        setStatus() {
          throw Error('offline');
        },
        end() {
          this.ended++;
        },
      };
      spans.push(span);
      return span;
    },
  };
  const meter = {
    createHistogram: (name, { unit }) => ({ record: (value, attrs) => times.push([name, unit, value, attrs]) }),
  };
  const emit = openTelemetry({ tracer, meter });
  for (const runId of ['a', 'b']) {
    emit({ type: 'run.started', runId });
    emit({ type: 'stage.started', runId, stepId: 1, stage: 'generate' });
  }
  emit({
    type: 'stage.completed',
    runId: 'b',
    stepId: 1,
    status: 'failed',
    stage: 'generate',
    model: 'local',
    tokens: 10,
    durationMs: 12,
    prompt: 'secret',
  });
  emit({ type: 'tool.started', runId: 'b', stepId: 2, name: 'stock', args: 'secret' });
  emit({ type: 'tool.completed', name: 'stock', runId: 'b', stepId: 2, status: 'completed', durationMs: 7 });
  emit({
    type: 'run.completed',
    runId: 'b',
    status: 'error',
    errorCode: 'thread_conflict',
    totalTokens: 10,
    durationMs: 40,
  });
  emit({ type: 'run.completed', runId: 'a', status: 'cancelled', totalTokens: 0, durationMs: 50 });
  assert.equal(spans.length, 5);
  assert.equal(spans[2].attributes['error.type'], 'thread_conflict');
  assert.equal(spans[1].parent, spans[0]);
  assert.equal(spans[3].parent, spans[2]);
  assert.equal(spans[4].parent, spans[2]);
  assert.equal(spans[3].attributes['gen_ai.request.model'], 'local');
  assert.ok(spans.every(span => span.ended === 1));
  assert.doesNotMatch(JSON.stringify(spans), /secret/);
  assert.equal(spans[3].attributes['agent.tokens'], 10);
  assert.deepEqual(spans[4].initial, { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': 'stock' });
  assert.deepEqual(times, [
    [
      'gen_ai.execute_tool.duration',
      's',
      0.007,
      { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': 'stock' },
    ],
    [
      'gen_ai.invoke_agent.duration',
      's',
      0.04,
      { 'gen_ai.operation.name': 'invoke_agent', 'error.type': 'thread_conflict' },
    ],
    ['gen_ai.invoke_agent.duration', 's', 0.05, { 'gen_ai.operation.name': 'invoke_agent' }],
  ]);
});

import { createAgent } from '@agent-inside/core';
import { localProvider } from '../../../../examples/typescript/support/local-provider.mjs';

test('exporter failures cannot alter a real run or expose its message', async () => {
  const sent = [];
  let ended = 0;
  const tracer = {
    startSpan(name) {
      sent.push(name);
      return {
        setAttribute(key, value) {
          sent.push([key, value]);
          throw Error('offline');
        },
        end() {
          ended++;
          throw Error('offline');
        },
      };
    },
  };
  const meter = {
    createHistogram() {
      throw Error('offline');
    },
  };
  const agent = createAgent({ model: localProvider.model, decide: localProvider.decide });
  const result = await agent.run('private question', { onEvent: openTelemetry({ tracer, meter }) });
  assert.equal(result.finishReason, 'completed');
  assert.ok(ended > 1);
  assert.equal(ended, sent.filter(value => typeof value === 'string').length);
  assert.doesNotMatch(JSON.stringify(sent), /private question/);
});

test('telemetry observes the full response that crossed a per-run limit', async () => {
  const tracer = {
    startSpan(name) {
      return {
        setAttribute(key, value) {
          if (name === 'invoke_agent' && key === 'agent.tokens') total = value;
        },
        end() {},
      };
    },
  };
  let total;
  const agent = createAgent({ model: localProvider.model, decide: localProvider.decide });
  const turn = await agent.run('stock?', { limits: { tokenBudget: 2 }, onEvent: openTelemetry({ tracer }) });
  assert.equal(turn.finishReason, 'budget_exceeded');
  assert.ok(turn.usage.totalTokens > 2);
  assert.equal(total, turn.usage.totalTokens);
});

test('rejected sink promises never escape the observer', async () => {
  async function fail() {
    throw Error('unreachable');
  }
  const observe = openTelemetry({
    tracer: { startSpan: () => ({ setAttribute: fail, end: fail }) },
    meter: { createHistogram: () => ({ record: fail }) },
  });
  observe({ type: 'run.started', runId: 'a' });
  observe({ type: 'stage.completed', runId: 'a', stage: 'generate', tokens: 3 });
  observe({ type: 'run.completed', runId: 'a', status: 'completed', totalTokens: 3 });
  await new Promise(resolve => setImmediate(resolve));
});

test('completion metrics survive a tracer that cannot start a run', () => {
  const recorded = [];
  const emit = openTelemetry({
    tracer: {
      startSpan() {
        throw Error('offline');
      },
    },
    meter: {
      createHistogram(name) {
        return {
          record(seconds) {
            recorded.push([name, seconds]);
          },
        };
      },
    },
  });
  emit({ type: 'run.started', runId: 'r' });
  emit({ type: 'tool.completed', runId: 'r', stepId: 1, name: 'stock', status: 'failed', durationMs: 10 });
  emit({ type: 'run.completed', runId: 'r', status: 'error', durationMs: 50 });
  assert.deepEqual(recorded, [
    ['gen_ai.execute_tool.duration', 0.01],
    ['gen_ai.invoke_agent.duration', 0.05],
  ]);
});
