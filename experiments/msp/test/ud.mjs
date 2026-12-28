import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parse, rows, verify } from './shared.mjs';

const decimal = /^\p{Nd}+$/u;
function squeeze(s) {
  return s.replace(/\s/gu, '');
}
function pair(a, b) {
  return a.join(':') + '>' + b.join(':');
}

// Align the CoNLL-U surface tokens only after parsing the untouched text.
// An expansion like du -> de le has no literal internal byte boundary.
function align(text, tokens) {
  const spans = new Map(),
    starts = [],
    ends = [];
  let source = 0,
    flat = 0;
  for (const c of text) {
    const n = Buffer.byteLength(c);
    if (!/\s/u.test(c)) {
      starts[flat] = source;
      flat += c.length;
      ends[flat] = source + n;
    }
    source += n;
  }
  const compact = squeeze(text);
  let index = 0,
    covered = 0;
  for (const token of tokens) {
    const { id, form } = token;
    if (id.includes('.')) continue;
    const [first, last] = id.split('-').map(Number);
    if (first <= covered) continue;
    const value = squeeze(form);
    if (!value || !compact.startsWith(value, index)) return null;
    if (!last) spans.set(first, [starts[index], ends[index + value.length]]);
    else {
      covered = last;
      const pieces = tokens.filter(t => Number.isInteger(+t.id) && +t.id >= first && +t.id <= last);
      if (pieces.map(t => squeeze(t.form)).join('') === value) {
        let i = index;
        for (const p of pieces) {
          const end = i + squeeze(p.form).length;
          spans.set(+p.id, [starts[i], ends[end]]);
          i = end;
        }
      }
    }
    index += value.length;
  }
  return index === flat ? spans : null;
}

function gold(tokens) {
  const forms = new Map(tokens.map(t => [+t.id, t.form]));
  const pairs = [];
  for (const { id, form, head, rel } of tokens) {
    if (!Number.isInteger(+id) || !head) continue;
    if (rel === 'nummod' && decimal.test(form)) pairs.push([+id, head, 'num']);
    if (rel === 'clf' && decimal.test(forms.get(head))) pairs.push([head, +id, 'clf']);
  }
  return pairs;
}

function empty() {
  return Object.fromEntries(
    'sentences digitSentences aligned eligible omitted nummod clf predictions numMatches clfMatches nodes allEdges quantity unit minimum maximum range'
      .split(' ')
      .map(k => [k, 0]),
  );
}

function score(stats) {
  const correct = stats.numMatches + stats.clfMatches;
  const div = (x, y) => (y ? x / y : null);
  return {
    ...stats,
    precision: div(correct, stats.predictions),
    recall: div(correct, stats.nummod + stats.clf),
    numOnlyPrecision: div(stats.numMatches, stats.predictions),
    numOnlyRecall: div(stats.numMatches, stats.nummod),
  };
}

function evaluate(block, stats, notes) {
  const lines = block.split('\n');
  const text = lines.find(line => line.startsWith('# text =')).replace(/^# text = ?/, '');
  const graph = parse(text);
  const parts = verify(text, graph);
  assert.deepEqual(parse(text), graph);
  stats.sentences++;
  stats.digitSentences += Number(/\p{Nd}/u.test(text));
  stats.nodes += graph.nodes.length;
  stats.allEdges += graph.edges.length;
  for (const edge of graph.edges) stats[edge.relation]++;
  const tokens = lines
    .filter(l => l && !l.startsWith('#'))
    .map(line => {
      const [id, form, , , , , head, rel] = line.split('\t');
      return { id, form, head: +head, rel: rel.split(':')[0] };
    });
  const spans = align(text, tokens);
  const expected = gold(tokens);
  stats.eligible += expected.length;
  const links = new Map();
  if (spans) stats.aligned++;
  for (const [digit, target, label] of expected) {
    if (!spans?.has(digit) || !spans.has(target)) {
      stats.omitted++;
      continue;
    }
    const key = pair(spans.get(digit), spans.get(target));
    assert.ok(!links.has(key));
    links.set(key, label);
    stats[label === 'num' ? 'nummod' : 'clf']++;
  }
  for (const { from, to, relation } of graph.edges) {
    const key = pair(graph.nodes[from].span, graph.nodes[to].span);
    let match = 'other';
    if (spans && (relation === 'unit' || relation === 'quantity') && decimal.test(parts[from])) {
      stats.predictions++;
      match = links.get(key) ?? 'miss';
      if (match !== 'miss') {
        stats[match + 'Matches']++;
        links.delete(key);
      }
    }
    if (process.env.MSP_AUDIT)
      notes.push({
        id: stats.sentences,
        span: graph.nodes[from].span,
        text,
        from: parts[from],
        to: parts[to],
        relation,
        match,
      });
  }
}

function testFormat() {
  const ex = [
    { id: '1-2', form: 'du' },
    { id: '1', form: 'de' },
    { id: '2', form: 'le' },
    { id: '3', form: '🍉' },
    { id: '4', form: '2' },
    { id: '5', form: 'k g' },
  ];
  assert.deepEqual(
    [...align('du 🍉 2 kg', ex)],
    [
      [3, [3, 7]],
      [4, [8, 9]],
      [5, [10, 12]],
    ],
  );
  assert.equal(align('dus 🍉 2 kg', ex), null);
  const stats = empty();
  evaluate(
    '# text = 3只青蛙\n1\t3\t_\tNUM\t_\t_\t3\tnummod\t_\t_\n2\t只\t_\tNOUN\t_\t_\t1\tclf\t_\t_\n3\t青蛙\t_\tNOUN\t_\t_\t0\troot\t_\t_',
    stats,
    [],
  );
  assert.deepEqual([stats.numMatches, stats.clfMatches, stats.predictions], [1, 1, 2]);
}
testFormat();
const byLanguage = {};
const aggregate = empty();
const hashes = new Map(
  readFileSync('test/ud-sha256.txt', 'utf8')
    .trim()
    .split('\n')
    .map(l => l.split('  ').reverse()),
);
for (const [lang, repo] of rows('ud-sources')) {
  const file = lang + '_' + repo.split('-')[1].toLowerCase() + '-ud-test.conllu';
  const data = readFileSync('dist/ud/' + file);
  assert.equal(createHash('sha256').update(data).digest('hex'), hashes.get(file));
  const stats = empty(),
    notes = [];
  for (const block of data.toString().trimEnd().split(/\n\n+/)) evaluate(block, stats, notes);
  assert.equal(stats.eligible, stats.nummod + stats.clf + stats.omitted);
  for (const key of Object.keys(aggregate)) aggregate[key] += stats[key];
  byLanguage[lang] = score(stats);
  if (process.env.MSP_AUDIT) writeFileSync('dist/ud/' + lang + '.audit', notes.map(n => JSON.stringify(n)).join('\n'));
}
console.log(JSON.stringify({ byLanguage, aggregate: score(aggregate) }, null, 2));
