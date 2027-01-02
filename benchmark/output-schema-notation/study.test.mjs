import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { fixtures } from './fixtures.mjs';
import { normalize, format, arms } from './format.mjs';
import { run, score } from './turn.mjs';
const items = fixtures();
const example = {
  type: 'object',
  properties: {
    records: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          amount: { type: 'number', description: 'Transaction amount' },
          currency: { type: 'string', description: 'Currency code' },
        },
        required: ['currency'],
      },
    },
  },
  required: ['records'],
};
test('optional container, arbitrary keys and nullable array layers', () => {
  const s = structuredClone(example);
  s.required = [];
  s.properties.records.items.properties['unit.cost?'] = {
    type: 'array',
    items: { type: 'array', items: { type: ['number', 'null'] } },
  };
  assert.equal(
    format(normalize(s), 'E'),
    'records?[].amount?: number // Transaction amount\nrecords?[].currency: string // Currency code\nrecords?[]."unit.cost?"?[][]: number | null',
  );
  assert.equal(format(normalize(s), 'D').includes('(number | null)[][]'), true);
  assert.throws(() => normalize({ anyOf: [{ type: 'string' }, { type: 'boolean' }] }));
  assert.throws(() => normalize({ $ref: '#' }));
  assert.equal(format(normalize({ type: 'array', items: { type: 'string' } }), 'E'), '$[]: string');
  assert.equal(format(normalize({ type: 'string' }), 'D'), 'string');
});
// Independent TypeScript parser for the measured subset.
function flatten(text) {
  const src = ts.createSourceFile('schema.ts', 'type T = ' + text, ts.ScriptTarget.Latest, true);
  assert.equal(src.parseDiagnostics.length, 0);
  function walk(t, path, doc) {
    while (ts.isArrayTypeNode(t)) {
      path += '[]';
      t = t.elementType;
    }
    if (!ts.isTypeLiteralNode(t)) return [path + ': ' + t.getText() + doc];
    const lines = doc ? [path + ': object' + doc] : [];
    for (const m of t.members) {
      const comment = src.text.slice(m.end).split('\n')[0];
      lines.push(...walk(m.type, (path ? path + '.' : '') + m.name.getText() + (m.questionToken ? '?' : ''), comment));
    }
    return lines;
  }
  return walk(src.statements[0].type, '', '').join('\n');
}
test('all measured definitions preserve types, order and descriptions', () => {
  const roots = [normalize(example), ...items.flatMap(t => t.defs.map(d => d.root))];
  for (const root of roots) {
    const e = format(root, 'E');
    assert.equal(flatten(format(root, 'D')), e);
    for (const a of arms) assert.deepEqual(format(root, a).match(/ \/\/ .*/g), e.match(/ \/\/ .*/g));
  }
});
test('outgoing SDK requests agree after removing output hints', async () => {
  for (const task of [items[8], items[110], items[160]]) {
    let ref;
    for (const arm of arms) {
      await assert.rejects(
        run(task, arm, 'gpt-6-luna', async body => {
          for (const t of body.tools) t.description = t.description.split('\nOutput: ')[0];
          ref ??= body;
          assert.deepEqual(body, ref);
          throw Error('offline');
        }),
        /^Error: offline$/,
      );
    }
  }
  assert.equal(score(items[0], [], items[0].expected).success, false);
});
