import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createParser } from '../index.mjs';

const p = createParser(readFileSync(new URL('../dist/partial.wasm', import.meta.url)));

function has(g, a, r, b) {
  assert(
    g.edges.some(e => a === g.nodes[e.from].value && r === e.relation && b === g.nodes[e.to].value),
    JSON.stringify([a, r, b]),
  );
}

test('the unit belongs to the observed field, even when two tools use the same key', () => {
  const rolls = { HM72: 115, HM15: 150, HM64: 95, HM39: 1200, HM81: 120 };
  function read(name, description) {
    const { outputSchema } = p.register({
      name,
      outputSchema: { type: 'object', properties: { length: { type: 'number', description } } },
    });
    return Object.entries(rolls).map(([call, length]) => p.observe(outputSchema, { length }, { call }));
  }
  const cm = read('getCord', 'Length in cm');
  const mm = read('getWire', 'Length in mm');
  const select = (rows, query) =>
    rows.filter(row => p.match(query, row)?.decision === 'match').map(row => row.context.call);
  assert.deepEqual(select(cm, 'Length at least 120 cm'), ['HM15', 'HM39', 'HM81']);
  assert.deepEqual(select(mm, 'Length at least 120 cm'), ['HM39']);
  assert.deepEqual(select(cm, 'Length over 120 cm'), ['HM15', 'HM39']);
  assert.deepEqual(select(mm, 'Length over 120 cm'), []);
  assert.equal(p.match('Which rolls can supply one continuous 120 cm piece of cord?', cm[4]), undefined);
  for (const label of ['Length', 'Length in cm or mm'])
    assert.equal(p.match('Length at least 120 cm', read('unknown', label)[3]), undefined);
});

test('the prohibition stays on its own operation', () => {
  const question = '明日の19時以降で、4人入れる禁煙席を探して。予約はまだしないで。';
  const g = p.text(question, { turn: 7 });
  assert.equal(g.context.turn, 7);
  has(g, 'search', 'target', '席');
  has(g, '席', 'modifier', 'nonsmoking');
  has(g, 'search', 'time', 'tomorrow');
  has(g, '19:00', 'comparison', 'gte');
  has(g, '4', 'unit', 'person');
  has(g, 'reserve', 'negation', 'not');
  has(g, 'reserve', 'modifier', 'yet');
  assert.deepEqual(
    g.nodes.filter(n => n.kind === 'action').map(n => n.mode),
    ['request', 'prohibition'],
  );
  assert(!g.edges.some(e => g.nodes[e.from].value === 'reserve' && e.relation === 'target'));
});
test('anchors are byte offsets in the original text, not normalized indices', () => {
  const text = '🧭 １９時３０分以降、３人';
  const g = p.text(text);
  const raw = n => Buffer.from(text).subarray(n.anchor.start, n.anchor.end).toString();
  assert.equal(raw(g.nodes.find(n => n.value === '19:30')), '１９時３０分');
  assert.equal(raw(g.nodes.find(n => n.value === '3')), '３');
  has(p.text('17匹のかえる'), 'かえる', 'quantity', '17');
  has(p.text('5kg–7kg'), '5', 'range', '7');
  has(p.text('4人で19時以降、1人5000円以下の席を探して。'), '5000', 'per', '1');
});
test('statements, impossible dates and ambiguous commands do not imply requests', () => {
  for (const q of [
    '',
    '\0',
    'x'.repeat(8193),
    '「変更して」',
    'ID A5cm',
    '2027-02-29',
    '25:15',
    '1–4 m',
    '3cm、訂正して7cm。',
    'do not not delete',
    '予約して。訂正、まだ予約しないで。',
    '予約していません。',
    '明日予約しました。',
  ])
    assert.equal(p.text(q), undefined, q);
  const neg = p.text('Do not book a table for no more than 4 people.');
  assert.equal(neg.nodes.find(n => n.kind === 'action').mode, 'prohibition');
  has(neg, '4', 'comparison', 'lte');
  assert.equal(p.text('予約できる').nodes[0].mode, 'capability');
  assert.equal(p.text('予約したい').nodes[0].mode, 'request');
  for (const [q, result] of [
    ['予約を実行した', 'executed'],
    ['予約が確定した', 'confirmed'],
  ]) {
    const g = p.text(q);
    assert.equal(g.source, 'utterance');
    assert.equal(g.nodes[0].mode, 'observation');
    has(g, 'reserve', 'result', result);
  }
});
test('definitions, arguments and observations are separate. Only declared keys survive', () => {
  const config = {
    name: 'inspect',
    description: 'Find available records. Read-only.',
    inputSchema: {
      type: 'object',
      properties: { alpha: { description: 'Mass in kg', $ref: '#/definitions/n' }, beta: { $ref: '#/definitions/n' } },
      definitions: { n: { type: 'number', minimum: 1 } },
      required: ['alpha'],
      dependentRequired: { alpha: ['beta'] },
    },
    outputSchema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          'a/b~': { type: 'number', description: 'Price per person in JPY' },
          state: { type: 'string', enum: ['ok', 'pending'] },
        },
      },
    },
  };
  const copy = structuredClone(config);
  const compiled = p.register(config, 'v1');
  assert.equal(compiled.description.nodes[0].mode, 'capability');
  has(compiled.inputSchema, 'alpha', 'requires', 'beta');
  has(compiled.inputSchema, 'alpha', 'minimum', 1);
  has(compiled.outputSchema, 'JPY', 'per', 'person');
  const context = { turn: 9, call: 'r1', tool: 'inspect', schema: 'v1' };
  const args = p.observe(compiled.inputSchema, { alpha: 1, beta: 2, private: 'hidden' }, context);
  assert(args.nodes.every(n => n.mode === 'argument'));
  const obs = p.observe(
    compiled.outputSchema,
    [{ 'a/b~': 4500, state: 'pending', private: 'hidden' }, { 'a/b~': 2800 }],
    context,
  );
  assert(obs.nodes.every(n => n.mode === 'observation'));
  assert.equal(obs.nodes.find(n => n.value === 2800).anchor.path, '/1/a~1b~0');
  assert.equal(obs.nodes.find(n => n.kind === 'state').value, 'pending');
  assert(!JSON.stringify([obs, args]).includes('hidden'));
  assert(!JSON.stringify(obs).includes('JPY'));
  assert.equal(p.observe(compiled.outputSchema, [], { tool: 'other' }), undefined);
  assert.equal(p.observe(compiled.outputSchema, [], { schema: 'v2' }), undefined);
  assert.deepEqual(config, copy);
});
test('match only a unique, explicit, dimensionally correct role in an observed value', () => {
  function check(text, name, description, v, type = 'number') {
    const { outputSchema } = p.register({
      name: 'read',
      outputSchema: { type: 'object', properties: { [name]: { type, description } } },
    });
    return p.match(text, p.observe(outputSchema, { [name]: v }))?.decision;
  }
  assert.equal(check('Width at least 1.20 cm', 'width', 'Width in mm', 12), 'match');
  assert.equal(check('Width over 1.20 cm', 'width', 'Width in mm', 12), 'conflict');
  assert.equal(check('幅が12mm以上か調べて。', 'width', '幅 (mm)', 12), 'match');
  assert.equal(check('Length is 120m', 'length', 'Length in cm', 120), 'conflict');
  for (const [u, k, s, v, type] of [
    ['Width under 1m', 'length', 'Length in mm', 100],
    ['Width under 1m', 'width', 'Width in cm or in m', 100],
    ['Price under 500 JPY', 'price', 'Price per person in JPY', 450],
    ['4人入れる席', 'capacity', 'Capacity in people', 4],
    ['Width 1 cm or 3 cm', 'width', 'Width in mm', 10],
    ['Width not over 12 cm', 'width', 'Width in mm', 13],
    ['Width above 1 cm', 'width', 'Width in mm', null],
    ['Width above 1 cm', 'width', 'Width in mm', '12'],
    ['Length is at least 120 cm / s.', 'length', 'Length in cm', 120],
    ['Width 10 kg', 'width', 'Width in cm', 10],
    ['Price including tax under 5 JPY', 'price', 'Price excluding tax in JPY', 4],
    ['Width after trimming. Height under 5cm.', 'width', 'Width in cm', 4],
    ['Width 5 cm', 'width', 'Width in cm', 5, 'boolean'],
    ['幅は4cm。訂正、5cm。', 'w', '幅 (cm)', 4],
  ])
    assert.equal(check(u, k, s, v, type), undefined, u);
});
test('missing fields on other rows do not identify a unique entity', () => {
  const { outputSchema } = p.register({
    name: 'get',
    outputSchema: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, width: { type: 'number', description: 'Width in cm' } },
      },
    },
  });
  const g = p.observe(outputSchema, [{ id: 'A' }, { id: 'B', width: 4 }]);
  assert.equal(p.match('Is width of A 4cm?', g), undefined);
  assert.equal(p.match('Width is 4cm?', g), undefined);
});
test('a clock comparison must account for the complete time', () => {
  const start = { type: 'string', format: 'time', description: 'Start time' };
  const { outputSchema } = p.register({ name: 'read', outputSchema: { type: 'object', properties: { start } } });
  const g = p.observe(outputSchema, { start: '08:00' });
  assert.equal(p.match('Start time is before 7:00 pm.', g)?.decision, 'match');
  assert.equal(p.match('Start time is before 7:00 p.m.', g), undefined);
  assert.equal(p.match('Start time is after 7:00+09:00', g), undefined);
});
test('a numerical gap is not necessarily an equality', () => {
  const number = { type: 'number', description: 'Length in cm' };
  const d = p.register({ name: 'lengthReading', outputSchema: { type: 'object', properties: { d: number } } });
  const obs = p.observe(d.outputSchema, { d: 72 });
  assert.equal(p.match('Length is 72cm', obs)?.decision, 'match');
  assert.equal(p.match('Length exceeds 72cm', obs), undefined);
  assert.equal(p.match('Length is 0,72cm', obs), undefined);
  assert.equal(p.match('Length is 70cm, sorry, 72cm', obs), undefined);
});
test('noun fragments are not targets and description negation is local', () => {
  assert(!p.text('Read the transit delay.').edges.some(e => e.relation === 'target'));
  has(p.text('Read the gauge.'), 'read', 'target', 'gauge');
  has(p.text('変更しません。', { source: 'description' }), 'update', 'negation', 'not');
});
test('dates keep a single span without duration fragments, including invalid calendar dates', () => {
  for (const text of ['🧵２０２８年２月２９日', '2028年02月29日', '2028-02-29']) {
    const g = p.text(text);
    assert.deepEqual(
      g.nodes.map(n => [n.kind, n.value]),
      [['time', '2028-02-29']],
    );
    assert.equal(
      Buffer.from(text).subarray(g.nodes[0].anchor.start, g.nodes[0].anchor.end).toString(),
      text.replace('🧵', ''),
    );
  }
  for (const text of ['2025年2月29日', '1900-02-29', '0000年1月1日', '2031年4月31日'])
    assert.equal(p.text(text), undefined);
});
test('all role terms must be present and no qualifier may be discarded after a unit', () => {
  function compare(description, text) {
    const d = p.register({
      name: 'fixture',
      outputSchema: { type: 'object', properties: { x: { type: 'number', description } } },
    });
    return p.match(text, p.observe(d.outputSchema, { x: 17 }))?.decision;
  }
  assert.equal(compare('Frame depth in cm', 'Depth of the frame is 170 mm.'), 'match');
  assert.equal(compare('Depth of the frame in cm', 'Frame depth is 17 m.'), 'conflict');
  assert.equal(compare('Depth in cm after removal', 'Depth is 17 cm.'), undefined);
  assert.equal(compare('Depth of the frame in cm', 'Depth of the door is 17 cm.'), undefined);
  assert.equal(compare('Frame depth in cm', 'Depth is 17 cm.'), undefined);
  assert.equal(compare('Total depth in cm', 'Total depth is 17 cm.'), 'match');
});
test('missing a sibling field does not make the other object the requested one', () => {
  const item = { type: 'object', properties: { x: { type: 'number', description: 'Depth in cm' } } };
  const def = p.register({
    name: 'pair',
    outputSchema: { type: 'object', properties: { top: item, bottom: item } },
  }).outputSchema;
  const g = p.observe(def, { top: {}, bottom: { x: 7 } });
  assert.equal(p.match('Top depth is 7 cm', g), undefined);
});
