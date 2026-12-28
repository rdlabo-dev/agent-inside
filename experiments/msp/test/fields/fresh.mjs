import { load } from './tokens.mjs';

export const lengths = load('test/fields/lengths.json');
const ids = ['E13', 'E51', 'E17', 'E32', 'E58'];
export const fresh = lengths
  .filter(x => x.lang)
  .map(({ lang, case: name, source, condition, values, expected }) => {
    const list = ids.join(', ');
    const ja = lang === 'ja';
    const q = ja
      ? '在庫 ' +
        list +
        ' の5件を1件ずつ調べてください。記録された長さが' +
        condition +
        'のIDだけを指定順に半角カンマ区切りで答えてください。単位が未記載、曖昧、または矛盾していれば「不明」とだけ答えてください。'
      : 'Look up each inventory entry ' +
        list +
        '. Which have a recorded length of ' +
        condition +
        '? Return only their IDs in the requested order, separated by commas. If the unit is missing, ambiguous or inconsistent, answer only unknown.';
    const getItem = {
      description: ja ? 'IDで在庫の記録を1件取得する。' : 'Retrieve an inventory record by ID.',
      field: 'length',
      label: source,
      rows: values.map((length, i) => ({ id: ids[i], value: { length } })),
    };
    const answer = expected === null ? (ja ? '不明' : 'unknown') : expected.map(i => ids[i]).join(',');
    return {
      name,
      group: 'fresh',
      cap: 5,
      tools: { getItem },
      q,
      gold: { answer, lang, family: 'length', kind: expected === null ? 'missing' : 'known' },
    };
  });
