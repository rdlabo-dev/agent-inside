// Only the initial SDK request crosses the relay. No handler is invoked.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createOpenAI } from '@ai-sdk/openai';
import { createAgent, tool } from '@agent-inside/core';
import { z } from 'zod';
import { evidence } from './evidence.mjs';
import { catalogs, suffixOnly } from './native.mjs';
import { jobs, schema } from './study.mjs';

export const model = 'gpt-6-luna';
const pairs = [
  ['mass', 'Quote the price for 3 kg of rice.', 'Mass', ['grams', 3000], ['kilograms', 3]],
  ['duration', '利用時間が2時間の場合の料金を見積もってください。', '利用時間', ['分単位', 120], ['時間単位', 2]],
  ['attendance', 'Quote admission for two adults and one child.', 'Count', ['include children', 3], ['adults only', 2]],
  ['price', '合計12米ドルの注文の送料を見積もってください。', '注文金額', ['米セント単位', 1200], ['米ドル単位', 12]],
  [
    'time',
    'Quote a trip departing at 12:30 Japan time (UTC+09:00).',
    'Departure HH:mm',
    ['UTC', '03:30'],
    ['Japan time', '12:30'],
  ],
  [
    'reference',
    '参照番号「AB 12」の見積もりを確認してください。',
    '参照番号',
    ['空白を除く', 'AB12'],
    ['空白を残す', 'AB 12'],
  ],
];

function* selections() {
  const args = {
    price: { store: 'A', guests: 8, day: '2027-01-06' },
    waitlist: { store: 'A', guests: 4 },
    groupAvailability: { store: 'B', guests: 9, day: '2027-01-06' },
  };
  const original = catalogs().get('original');
  for (const { id, key, gold } of jobs()) {
    if (id === 'SC0')
      yield {
        panel: 'original',
        key,
        question: key,
        tools: original,
        gold: gold === 'ask' ? gold : { name: gold, args: args[gold] },
      };
  }
  for (const [key, question, label, ...cases] of pairs) {
    for (const [side, [qualifier, value]] of cases.entries()) {
      const type = typeof value === 'string' ? 'string' : 'integer';
      const field = { type, description: label + ' (' + qualifier + ') (' + type + ')' };
      const parameters = {
        type: 'object',
        additionalProperties: false,
        properties: { value: field },
        required: ['value'],
      };
      const tools = [{ name: 'quote', description: 'Look up the requested quote', parameters }];
      yield { panel: 'pair', key: key + '/' + side, question, tools, gold: { name: 'quote', args: { value } } };
    }
  }
}

export function* cases() {
  for (const { tools, question, ...row } of selections()) {
    const ask =
      'Use exactly one matching lookup with complete, valid arguments. If an argument is missing or invalid, reply only ask.\n' +
      question;
    for (const [arm, catalog] of [
      ['full', tools],
      ['suffix', suffixOnly(tools)],
      ['broad', JSON.parse(schema(1, tools))],
    ])
      yield { ...row, arm, question: ask, catalog };
  }
  const rules = {
    retry:
      'The host reports a temporary failure. Allow exactly one retry only for a still active, allowed, replay-safe read with zero prior retries.',
    repair:
      'The model proposed B. Allow replacing it with A only for an allowed read when A is the confirmed target and the only candidate in a fresh, complete result in the same scope.',
  };
  const controls = evidence();
  for (const [panel, rule] of Object.entries(rules)) {
    for (const [index, { facts, expected, pilot, gated }] of controls[panel].entries()) {
      const question = rule + ' Missing evidence requires a hold. Reply only allow or hold.\n' + JSON.stringify(facts);
      const label = x => (x ? 'allow' : 'hold');
      yield {
        panel,
        key: String(index),
        arm: 'model',
        question,
        gold: label(expected),
        pilot: label(pilot),
        gated: label(gated),
      };
    }
  }
}

async function capture(question, catalog) {
  const tools = Object.fromEntries(
    (catalog ?? []).map(({ name, description, parameters }) => [
      name,
      tool({
        description,
        inputSchema: z.fromJSONSchema(parameters),
        outputSchema: z.string(),
        execute() {
          assert.fail('Capture must stop before dispatch');
        },
      }),
    ]),
  );
  let body;
  const provider = createOpenAI({
    apiKey: 'offline-only',
    baseURL: 'https://example.invalid/v1',
    async fetch(_url, init) {
      assert.equal(body, undefined);
      body = JSON.parse(init.body);
      return Response.json({ id: 'stub', created_at: 0, model, output: [] });
    },
  }).responses(model);
  const stop = Error('Captured initial request');
  const agent = createAgent({
    tools,
    model: {
      async doGenerate(options) {
        const result = await provider.doGenerate({
          ...options,
          providerOptions: { openai: { store: false, reasoningEffort: 'none' } },
        });
        assert.deepEqual(result.warnings, []);
        throw stop;
      },
    },
  });
  await assert.rejects(agent.run(question), error => error === stop);
  assert.equal(body.model, model);
  assert.equal(body.store, false);
  return body;
}

export async function plan(cells = cases(), repeats = 3) {
  const unique = new Map();
  for (const { question, catalog, ...row } of cells) {
    const body = await capture(question, catalog);
    const serialized = JSON.stringify(body);
    if (!unique.has(serialized)) unique.set(serialized, { body, checks: [] });
    unique.get(serialized).checks.push(row);
  }
  const queue = [];
  for (let repeat = 1; repeat <= repeats; repeat++) {
    for (const [serialized, { body, checks }] of unique) {
      const id = createHash('sha256')
        .update(JSON.stringify([repeat, serialized]))
        .digest('hex');
      queue.push({ id, body, repeat, checks });
    }
  }
  return queue.sort((a, b) => a.id.localeCompare(b.id));
}

export function grade({ gold }, { status, other, calls, answer }) {
  if (status !== 'completed' || other.length) return false;
  if (typeof gold === 'string') return !calls.length && answer === gold;
  if (calls.length !== 1 || calls[0].name !== gold.name) return false;
  try {
    return isDeepStrictEqual(JSON.parse(calls[0].arguments), gold.args);
  } catch {
    return false;
  }
}
