import { sdk, trace, hash } from './trace.mjs';
import { fixtures } from '../fixtures.mjs';
import { score } from '../turn.mjs';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const pool = fixtures();
const reports = [];
const amounts = 'gross net discount tax shipping refunds outstanding units customers returns disputes'.split(' ');
const labels = 'account region currency period manager category channel updatedAt'.split(' ');
for (const area of [
  'Retail',
  'Wholesale',
  'Online',
  'Franchise',
  'Warehouse',
  'Outlet',
  'Partner',
  'Affiliate',
  'Marketplace',
  'Enterprise',
])
  for (const period of ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Annual', 'Fiscal', 'PriorYear', 'Rolling']) {
    const result = Object.fromEntries([
      ...amounts.map((k, j) => [k, 120 + j]),
      ...labels.map((k, j) => [k, ['HQ', 'East', 'JPY', period, 'Sales', 'General', area, '2026-12-01'][j]]),
    ]);
    reports.push({
      name: 'get' + area + period + 'Summary',
      description: 'Read ' + period + ' financial and operational totals for the ' + area + ' channel.',
      result,
      outputSchema: z.object(
        Object.fromEntries(
          Object.entries(result).map(([k, v]) => [k, typeof v === 'number' ? z.number() : z.string()]),
        ),
      ),
    });
  }
export function taskOf(group, i, count) {
  const prior = group >= 15;
  const t = pool.find(t => t.key === 'case-' + group + '-' + i);
  const id = t?.id ?? 'R' + (731 + i);
  let defs, question, expected, needs;
  if (prior) {
    const code = '00' + (61 + i),
      amount = 53 + i * 7;
    const history = {
      name: 'getShipment',
      description: 'Retrieve shipment for order',
      result: { code, fee: amount },
      outputSchema: z.object({ code: z.string(), fee: z.number() }),
    };
    const next = {
      name: 'getDelivery',
      description: 'Check delivery by shipment code',
      input: code,
      result: { status: '出荷済', surcharge: 7 },
      outputSchema: z.object({ status: z.enum(['出荷済', '準備中']), surcharge: z.number() }),
    };
    defs = [history, next];
    needs = group === 15 ? [] : ['getDelivery'];
    question =
      '先ほどの注文' +
      id +
      'の' +
      (group === 15 ? '送料はいくら？' : '出荷コードで配送を照会し、先ほどの送料と配送追加料金の合計は？') +
      '数値のみ。';
    expected = String(amount + (group === 15 ? 0 : 7));
  } else {
    ({ question, expected } = t);
    const rename = name =>
      name === 'resolve'
        ? 'checkDelivery'
        : [
            '',
            'getOrder',
            'getSales',
            'getBranch',
            'getDiscount',
            '',
            '',
            '',
            'getShipment',
            'getRevenue',
            'getMember',
            'getParcel',
            '',
            '',
            'getDispatch',
          ][group] + name.slice(-1);
    defs = t.defs.map(d => ({ ...d, name: rename(d.name) }));
    needs = t.needs.map(rename);
    if (group === 8 || group === 11)
      defs = defs.map(d =>
        d.name === 'checkDelivery'
          ? { ...d, outputSchema: z.object({ status: z.enum(['配達済', '準備中', '発送済']) }) }
          : d,
      );
  }
  const seed = prior ? defs[0] : null;
  const all = reports.slice(0, count);
  all.splice((group * 7 + i * 13) % (count + 1), 0, ...defs);
  return { group, i, id, question, expected, needs, defs: all, seed };
}
export async function run(job, send, steps = []) {
  const { arm, model, group, i, count } = job;
  const { tool, createAgent, memoryStorage } = await sdk(arm);
  const task = taskOf(group, i, count),
    calls = [],
    log = [];
  let seeding = !!task.seed,
    failure,
    answer,
    error;
  const tools = Object.fromEntries(
    task.defs.map(d => [
      d.name,
      tool({
        description: d.description,
        enabled: true,
        inputSchema: z.object({ id: d.inputType === 'number' ? z.number() : z.string() }).strict(),
        outputSchema: d.outputSchema,
        execute({ id }) {
          const valid = id === (d.input ?? task.id);
          if (!seeding) calls.push({ name: d.name, id, valid });
          if (!valid) throw Error('Record unavailable');
          return d.result;
        },
      }),
    ]),
  );
  const storage = memoryStorage(),
    opts = {};
  if (seeding) {
    let first = true;
    const model = {
      async doGenerate() {
        if (first) {
          first = false;
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'seed',
                toolName: task.seed.name,
                input: JSON.stringify({ id: task.id }),
              },
            ],
            finishReason: { unified: 'tool-calls' },
          };
        }
        return { content: [{ type: 'text', text: '確認しました。' }], finishReason: { unified: 'stop' } };
      },
    };
    opts.threadId = (
      await createAgent({ model, tools: { getShipment: tools.getShipment } }).run(
        '注文' + task.id + 'の出荷情報を確認して。',
        { storage },
      )
    ).threadId;
    opts.storage = storage;
    seeding = false;
  }
  const client = createOpenAI({
    apiKey: 'unused',
    async fetch(_, init) {
      try {
        const body = JSON.parse(init.body);
        body.reasoning = { effort: 'low' };
        for (const t of body.tools ?? []) t.strict = false;
        const response = await send(body),
          u = response.usage;
        steps.push({
          body,
          input: u.input_tokens,
          output: u.output_tokens,
          cached: u.input_tokens_details?.cached_tokens,
          reasoning: u.output_tokens_details?.reasoning_tokens,
          proposals: response.output.filter(x => x.type === 'function_call').map(x => [x.name, x.arguments]),
        });
        return Response.json(response);
      } catch (e) {
        failure = e;
        throw e;
      }
    },
  });
  const start = Date.now();
  try {
    answer = (
      await trace.run(log, () => createAgent({ model: client.responses(model), tools }).run(task.question, opts))
    ).output;
  } catch (e) {
    if (failure || !steps.length) throw failure ?? e;
    error = e.limitReason ?? e.reason ?? e.name;
  }
  return {
    ...job,
    started: new Date(start),
    ms: Date.now() - start,
    needs: task.needs,
    expected: task.expected,
    steps,
    log,
    answer,
    error,
    calls,
    ...score(task, calls, answer),
  };
}
if (import.meta.main) {
  const blocks = [];
  const dry = async body => ({
    id: 'resp_x',
    model: body.model,
    status: 'completed',
    created_at: 1,
    usage: { input_tokens: 0, output_tokens: 0 },
    output: [
      {
        type: 'message',
        id: 'msg_test',
        status: 'completed',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'OK', annotations: [] }],
      },
    ],
  });
  for (const group of [1, 2, 3, 4, 8, 11, 14, 15, 16])
    for (const i of [1, 2, 3]) {
      const rows = [];
      for (const arm of 'ABC') {
        const r = await run({ group, i, arm, model: 'gpt-6-luna', count: 50 }, dry);
        assert.equal(r.answer, 'OK');
        rows.push({ group, i, arm, log: r.log, wire: hash(r.steps[0].body) });
      }
      blocks.push(...rows);
      if (i === 1)
        console.log(
          group,
          rows.map(r => r.log.map(l => [l.bytes, l.reads, l.kind])),
        );
      if (group < 15) assert.equal(rows[1].wire, rows[2].wire);
    }
  writeFileSync('results/raw/catalog.json', JSON.stringify(blocks));
}
