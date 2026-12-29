import assert from 'node:assert/strict';
import test from 'node:test';
import { cases, compute, relevant } from './graph-data.mjs';
import { arms, baseline, render, represent } from './graph-forms.mjs';

const fixtures = [...cases('dev'), ...cases('confirm')];
function parsed(text) {
  return text.split('\n').map(row => row.split(' | '));
}
function bag(rows) {
  return rows.map(r => JSON.stringify(r)).sort();
}

function namesIn(c) {
  return new Set(c.store.triples.flatMap(([s, , o]) => [s, o]).filter(x => c.oracle.subjects.includes(x)));
}

test('48 arms share the question and cannot consult expected answers', () => {
  assert.equal(new Set(arms).size, 48);
  assert.equal(arms.length, 48);
  for (const c of fixtures) {
    const { id, lang, store, oracle, question } = c;
    const clean = { id, lang, store, oracle, question };
    for (const arm of arms) {
      const body = render(c, arm);
      assert.deepEqual(body, render(clean, arm));
      assert.ok(arms.includes(baseline(arm)));
      assert.ok(body.input[0].content.endsWith('\n\n' + question));
      if (body.tools) assert.equal(body.tool_choice, 'none');
    }
  }
});

test('JSON and table encodings retain duplicate and contradictory observations', () => {
  const duplicate = fixtures[0].store.triples[0];
  const extra = { ...fixtures[0], store: { triples: [duplicate, duplicate] } };
  for (const c of [...fixtures, extra]) {
    const table = represent(c, 'G28')
      .split('\n')
      .slice(1)
      .map(r => r.split('\t'));
    assert.deepEqual(table, c.store.triples);
    for (const suffix of ['', 'a']) {
      const read = arm => JSON.parse(represent(c, arm + suffix));
      const rows = parsed(represent(c, 'G24' + suffix));
      assert.deepEqual(
        read('G22').facts.map(({ subject, predicate, object }) => [subject, predicate, object]),
        rows,
      );
      assert.deepEqual(read('G23'), rows);
      const adjacency = Object.entries(read('G25')).flatMap(([s, edges]) => edges.map(([p, o]) => [s, p, o]));
      const nested = Object.entries(read('G26')).flatMap(([s, ps]) =>
        Object.entries(ps).flatMap(([p, os]) => os.map(o => [s, p, o])),
      );
      assert.deepEqual(bag(adjacency), bag(rows));
      assert.deepEqual(bag(nested), bag(rows));
    }
  }
});

test('all hop depths and ID substitutions resolve to exactly the original ordered observations', () => {
  for (const c of fixtures) {
    assert.equal(represent(c, 'G30'), represent(c, 'G3r'));
    assert.equal(represent(c, 'G30'), represent(c, 'G24'));
    assert.equal(represent(c, 'G31'), represent(c, 'G24a'));
    assert.equal(represent(c, 'G31'), represent(c, 'G40'));
    const names = namesIn(c);
    for (const [arm, depth] of Object.entries({ G30: 0, G31: 1, G32: 2, G33: 3, G35: 5, G48: 1, G49: 1 })) {
      const rows = parsed(represent(c, arm));
      const links = rows.splice(0, names.size * depth);
      const refs = new Map(links.map(([id, , to]) => [id, to]));
      assert.equal(refs.size, links.length);
      function check(value, expected) {
        for (let i = 0; i < (names.has(expected) ? depth : 0); i++) {
          assert.ok(refs.has(value));
          value = refs.get(value);
        }
        assert.equal(value, expected);
      }
      assert.equal(rows.length, c.store.triples.length);
      for (const [i, [s, p, o]] of rows.entries()) {
        const [target, predicate, value] = c.store.triples[i];
        check(s, target);
        assert.equal(p, predicate);
        check(o, value);
      }
    }
  }
});

test('all orders are permutations and no traversal drops disconnected or cyclic edges', () => {
  const extra = {
    ...fixtures[0],
    oracle: { subjects: ['A', 'B', 'C', 'D', 'E'], focus: ['B'], fields: ['x'] },
    store: {
      triples: [
        ['A', 'x', 'B'],
        ['A', 'x', 'C'],
        ['B', 'x', 'D'],
        ['C', 'x', 'A'],
        ['E', 'x', 'B'],
      ],
    },
  };
  assert.notEqual(represent(extra, 'G46'), represent(extra, 'G47'));
  for (const c of [...fixtures, extra]) {
    const original = bag(parsed(represent(c, 'G40')));
    for (const arm of arms.filter(a => /^G4[1-7]$/.test(a))) {
      assert.deepEqual(bag(parsed(represent(c, arm))), original);
    }
  }
});

test('visible definition changes no text, partial restatement preserves base, calculation uses observed facts', () => {
  for (const c of fixtures) {
    const original = represent(c, 'G50');
    const subset = relevant(c.oracle, c.store).map(i => c.store.triples[i]);
    for (const arm of arms.filter(a => /^G5\d$/.test(a))) {
      const hidden = render(c, arm);
      const visible = render(c, arm + 'v');
      assert.deepEqual(visible.input, hidden.input);
      assert.equal(visible.tools.length, 1);
      assert.equal(hidden.tools, undefined);
      if (arm !== 'G52') assert.ok(represent(c, arm).startsWith(original));
    }
    assert.equal(represent(c, 'G51'), original + '\n\n' + represent(c, 'G52'));
    const extra = subset.map(r => r.join(' | ')).join('\n');
    assert.equal(represent(c, 'G54'), extra ? original + '\n\n' + extra : original);
    if (!extra) assert.equal(represent(c, 'G55'), original);
    assert.ok(represent(c, 'G56').endsWith(' = ' + compute(c)));
  }
});

test('sentence, phrase and AMR-like forms preserve both endpoints, predicate and alias links', () => {
  for (const c of fixtures) {
    for (const suffix of ['', 'a']) {
      const rows = parsed(represent(c, 'G24' + suffix));
      const prose = represent(c, 'G20' + suffix).split('\n');
      const phrases = represent(c, 'G21' + suffix).split('\n');
      const amr = represent(c, 'G27' + suffix).split('\n');
      for (const lines of [prose, phrases, amr]) assert.equal(lines.length, rows.length);
      const names = namesIn(c);
      for (const [i, [s, p, o]] of rows.entries()) {
        const link = suffix && i < names.size;
        assert.ok(prose[i].includes(s) && prose[i].includes(o));
        if (!link) assert.ok(prose[i].includes(p));
        assert.equal(phrases[i], [s, p, o].join(' '));
        const match = amr[i].match(/^\(f\d+ \/ fact :subject (".*") :predicate (".*") :object (".*")\)$/u);
        assert.ok(match);
        assert.deepEqual(
          match.slice(1).map(value => JSON.parse(value)),
          [s, p, o],
        );
      }
    }
    const lines = represent(c, 'G29').split('\n');
    for (const [s, p, o] of c.store.triples)
      assert.ok(lines.some(line => line.includes(s) && line.includes(p) && line.includes(o)));
  }
});
