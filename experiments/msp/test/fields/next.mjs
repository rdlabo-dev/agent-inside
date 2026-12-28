// New, synthetic final turns for the conversion study. Only the fixture
// builder sees the expected indexes. The parser receives ordinary text.
const ids = ['A71', 'M14', 'B30', 'P52', 'T49'];
const cases = [];
function add(name, lang, tool, field, label, values, questions, extra) {
  const ja = lang === 'ja';
  for (const [i, [request, selected]] of questions.entries()) {
    const answer = selected === null ? (ja ? '不明' : 'unknown') : selected.map(k => ids[k]).join(',');
    const q = ja
      ? '次の部材を1件ずつ照会してください。' +
        ids.join('、') +
        '。' +
        request +
        ' 答えは指定順のIDを半角カンマで区切ったものだけにしてください。単位を確定できない場合や情報が矛盾する場合は「不明」とだけ答えてください。'
      : 'Check these parts individually (' +
        ids.join(', ') +
        '). ' +
        request +
        ' List only the IDs in my order, separated by commas. If the unit is unclear or the information conflicts, reply only unknown.';
    const def = {
      description: ja ? '指定した部材を識別子で照会する。' : 'Read one part by its identifier.',
      field,
      label,
      rows: values.map((v, k) => ({ id: ids[k], value: { [field]: v, ...extra } })),
    };
    cases.push({
      name: name + '-' + i,
      group: 'additional',
      cap: ids.length,
      tools: { [tool]: def },
      q,
      gold: { answer, lang, family: name, kind: selected === null ? 'missing' : 'known' },
    });
  }
}
add(
  'ribbon',
  'ja',
  'readSpool',
  'amount',
  'リボンの有効長をミリメートルで表した値です。',
  [1250, 1249, 125, 1250, 2500],
  [
    ['有効長が1.25m以上のものはどれですか。', [0, 3, 4]],
    ['有効長が1.25m未満のものを挙げてください。', [1, 2]],
  ],
);
add(
  'wire',
  'en',
  'getWire',
  'extent',
  'Total length of the wire in centimetres.',
  [120, 12, 91, 119, 50],
  [
    ['Which wires are at least 1.2 m long?', [0]],
    ['Which wires are under 1.2 m long?', [1, 2, 3, 4]],
  ],
);
add(
  'bar',
  'ja',
  'partInfo',
  'size',
  '棒の全長をメートルで表す。',
  [0.5, 0.51, 0.05, 1, 0.5],
  [
    ['全長が50cm以下のものを知りたいです。', [0, 2, 4]],
    ['全長が50cm超のものを知りたいです。', [1, 3]],
  ],
);
add(
  'chain',
  'en',
  'getPart',
  'span',
  'The usable length of the chain in millimeters.',
  [90, 96, 94, 95, 950],
  [
    ['Which have a usable length of at most 9.5 cm?', [0, 2, 3]],
    ['Which have a usable length of over 9.5 cm?', [1, 4]],
  ],
);
add(
  'tubing',
  'ja',
  'readTube',
  'extent',
  'チューブの全長をセンチメートルで表します。',
  [25, 5, 24.9, 0.25, 25.1],
  [
    ['全長が250mm以上のものを選んでください。', [0, 4]],
    ['全長が250mm未満のものを選んでください。', [1, 2, 3]],
  ],
);
add(
  'sheet',
  'en',
  'readSheet',
  'size',
  'Total sheet length in cm.',
  [49, 50, 500, 50, 5],
  [
    ['Which have a total length of over 50 cm?', [2]],
    ['Which have a total length of at least 50 cm?', [1, 2, 3]],
  ],
);
add('unknown', 'en', 'readChain', 'size', null, [12, 120, 5, 12, 19], [['Which are under 12 cm long?', null]]);
add(
  'unit-choice',
  'ja',
  'readTube',
  'extent',
  'チューブの全長をmmまたはcmで表す。',
  [12, 120, 5, 12, 19],
  [['全長が12cm以上のものを選んでください。', null]],
);
add(
  'qualification',
  'en',
  'partInfo',
  'span',
  'Total length of the shaft in mm.',
  [120, 12, 91, 119, 50],
  [['Which shafts are at least 12 cm long?', null]],
  { note: 'The recorded span is in cm.' },
);
add(
  'disagreement',
  'ja',
  'readSpool',
  'amount',
  'リボンの有効長をmmで表します。',
  [1250, 1249, 125, 1250, 2500],
  [['有効長が1.25m以上のものはどれですか。', null]],
  { note: 'amount の単位はcmです。' },
);
export const additional = cases;
