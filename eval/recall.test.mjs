import assert from 'node:assert/strict';
import test from 'node:test';
import { recallTurns } from './recall.mjs';

test('filters roots and orphan replies before ranking, then expands only direct subjects', () => {
  const rows = [
    { id: 'a', text: 'wine', keys: ['red', 'white'] },
    { id: 'b', text: 'different', keys: ['white'] },
    { id: 'c', text: 'wine', keys: ['red'] },
    { id: 'orphan', replyTo: 'a', text: 'wine sale', keys: [] },
    { id: 'excluded', text: 'wine sale', keys: [] },
    { id: 'child', replyTo: 'excluded', text: 'wine sale', keys: [] },
    { id: 'recent', text: 'latest', keys: [] },
  ];
  const seen = [];
  const result = recallTurns(rows, 'wine sale', {
    activeBudget: 1,
    startsTurn: row => !row.replyTo,
    include: row => row.id !== 'excluded',
    belongs: (row, root) => row.replyTo === root.id,
    searchable(row) {
      seen.push(row.id);
      return row.text;
    },
    subjects: row => row.keys,
    project: (row, archived) => (archived ? 'past ' + row.id : row.id),
  });
  assert.deepEqual(seen, ['a', 'b', 'c']);
  assert.deepEqual(result, { archived: ['past a', 'past c'], recent: ['recent'] });
});

for (const [locale, question, expected] of [
  ['zh', 'chá', 'chá'],
  ['ko', '쌀', '쌀'],
  ['tr', 'IŞIK', 'ışık'],
  ['fr', 'CAFÉ', 'cafe\u0301'],
  ['th', 'กาแฟ', 'กาแฟ'],
  ['en', 'a', 'a'],
])
  test('recalls words using ' + locale + ' boundaries and casing', () => {
    const result = recallTurns([expected, 'cake', 'latest'], question, {
      locale,
      activeBudget: 1,
      startsTurn: () => true,
      searchable: row => row,
      project: row => row,
    });
    assert.deepEqual(result.archived, [expected]);
  });
