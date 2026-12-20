import { createAgent } from '@agent-inside/core/ai-sdk';
import { sdkOptions } from '../../../../test/model-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../dist/context/conversation.js';
import { threadSnapshot } from '../dist/context/snapshot.js';

import { actionSdk } from './action-fixture.mjs';

async function render(turns, question, checkpoint) {
  const conversations = {
    async load() {
      return threadSnapshot.encode(snapshot({ messages: turns }, checkpoint));
    },
    async save() {},
  };
  const provider = actionSdk([]);
  let prompt;
  provider.models.routine.doGenerate = async input => {
    prompt = JSON.stringify(input.prompt);
    return {
      content: [{ type: 'text', text: 'Italy' }],
      finishReason: { unified: 'stop' },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
      warnings: [],
    };
  };
  const agent = createAgent({ ...sdkOptions(provider) }).threads({ conversations });
  const reply = await agent.thread({ scope: ['reader'], id: crypto.randomUUID() }).run(question);
  assert.equal(reply.errorCode, undefined);
  return prompt;
}

for (const checkpoint of [true, false]) {
  test(
    'conversation history respects corrections ' + (checkpoint ? 'after a checkpoint' : 'in pending history'),
    async () => {
      const turns = [
        'France only',
        'French',
        'Correction to Italy only',
        'Italian',
        'later',
        'reply'.repeat(900),
        'other',
        'answer'.repeat(900),
        'recent',
        'value'.repeat(900),
      ];
      const prompt = await render(turns, 'France?', checkpoint ? { through: '3', summary: 'Italy only' } : undefined);
      assert.match(prompt, /Italy only/);
      if (checkpoint) assert.doesNotMatch(prompt, /France only/);
      else {
        assert.equal(prompt.split('France only').length, 2);
        assert.ok(prompt.indexOf('France only') < prompt.indexOf('Italy only'));
      }
    },
  );
}

test('a keyword hit cannot revive a superseded request across a gap', async () => {
  const turns = detail => [
    'Ship to London',
    'Got it',
    'Another topic',
    'Got it',
    'Correction: send it to Leeds',
    'Got it',
    'later',
    detail,
    'other',
    'y'.repeat(25000),
    'recent',
    'ok',
  ];
  for (const question of ['Ship to which city?', 'Where should it go?']) {
    const prompt = await render(turns('x'.repeat(25000)), question);
    assert.match(prompt, /missingHistory/);
    assert.doesNotMatch(prompt, /London|Leeds/);
    const withCorrection = await render(turns('short'), question);
    assert.match(withCorrection, /Leeds/);
  }
});
