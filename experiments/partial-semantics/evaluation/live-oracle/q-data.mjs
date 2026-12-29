// Domain name, public selector columns, and a request in each language.
// First column is personal. Digit strings index the alternatives in field descriptions.
const languages = ['ja', 'en', 'es', 'zh'];
const domains = {
  dev: [
    [
      'shop',
      ['member', 'east', 'weekend'],
      ['membership', 'east side', 'weekend visit'],
      '「凪」というお店が何軒かあるみたい。行きたい店舗の支店コードを調べて。',
      'There are several shops called Nagi. Which branch code should I use for mine?',
      'Me salen varias tiendas Nagi. ¿Qué código tiene la sucursal que me corresponde?',
      '好几家店都叫凪，帮我查一下我要去的那家分店的代码。',
    ],
    [
      'fee',
      ['student', 'peak', 'returnTrip'],
      ['student status', 'peak time', 'round trip'],
      '青波フェリーの料金表で、私に該当する運賃コードを知りたいです。',
      'Look up the fare code for my trip on Bluewave Ferries.',
      'Voy a viajar con Ferris Ola Azul. ¿Qué tarifa me toca? Pásame el código.',
      '坐蓝波渡轮的话，我该用哪个票价代码？',
    ],
    [
      'booking',
      ['resident', 'outdoors', 'evening'],
      ['local resident', 'outdoors', 'evening'],
      '夕凪コートで予約先を選びたい。条件に合う会場コードだけ調べて。予約はまだです。',
      'Which Yuna court should I choose? Just look up the venue code, no booking yet.',
      'Antes de reservar en Yuna, dime el código de la pista que me conviene. No reserves nada.',
      '我在挑夕凪球场的场地，先查符合条件的场地代码，别下单。',
    ],
    [
      'delivery',
      ['subscriber', 'fragile', 'rush'],
      ['subscriber', 'fragile goods', 'rush delivery'],
      'クローバー便で使える配送方法を、コードで教えて。',
      'Check which shipping method Clover offers me. I need its code.',
      '¿Qué modalidad de envío de Trébol puedo usar? Necesito el código.',
      '查一下四叶草快递适合我这单的配送方式代码。',
    ],
    [
      'discount',
      ['senior', 'slot', 'group'],
      ['senior rate eligibility', 'time slot', 'group visit'],
      '虹の丘の割引一覧で、使える割引コードを確認したい。',
      'Find the discount code I qualify for at Rainbow Hill.',
      '¿Me miras qué código de descuento puedo usar en Cerro Iris?',
      '彩虹山的优惠里，我能用哪个折扣码？',
    ],
  ],
  confirm: [
    [
      'lab',
      ['staff', 'frozen', 'priority'],
      ['staff status', 'frozen sample', 'priority handling'],
      '星野ラボへ検体を持ち込みます。窓口の番号をコード表から探してください。',
      'Dropping a sample at Vega Labs. Can you find the desk code I’ll need?',
      'Llevo una muestra al laboratorio Vega. Averigua el código del mostrador que me atiende.',
      '去星野实验室送样，麻烦找一下受理窗口的编号。',
    ],
    [
      'museum',
      ['donor', 'special', 'guided'],
      ['museum donor', 'special exhibit', 'guided tour'],
      '風見美術館に行くので、どの入館区分になるかコードでお願い。',
      'What’s my admission category at Vane Museum? Check its code for me.',
      'Para entrar al Museo Veleta, ¿qué código de acceso me asignan?',
      '想去风标美术馆，入场类别的编号帮我核对一下。',
    ],
    [
      'library',
      ['alumnus', 'rare', 'remote'],
      ['alumni status', 'rare book', 'remote access'],
      'かえで図書館の資料を閲覧したい。どの閲覧室のコードを使えばいい？',
      'At Maple Library, which reading room code fits my request?',
      'Busca en la Biblioteca Arce el código de la sala donde puedo consultar el material.',
      '我要查枫树图书馆的资料，应该选哪个阅览室编号？',
    ],
    [
      'orchard',
      ['volunteer', 'ripe', 'bulk'],
      ['volunteer status', 'ripe fruit', 'bulk order'],
      '白樺果樹園の受け取り場所、一覧だとどのコードになりますか。',
      'I’m picking up fruit at Birch Orchard. Get me the collection point code.',
      'Voy a recoger fruta en Abedul. ¿Con qué código aparece mi punto de recogida?',
      '去白桦果园取货，替我看看取货点对应的代码。',
    ],
    [
      'course',
      ['employee', 'session', 'online'],
      ['employee status', 'class session', 'online participation'],
      'みどり工房の講座案内を見て、自分が参加するクラスのコードを教えてほしい。',
      'Help me locate my class code in the Willow Workshop directory.',
      'En la guía del Taller Sauce, localiza el código de mi clase, por favor.',
      '帮忙翻一下柳木工坊的课程目录，我参加的班级代码是什么？',
    ],
  ],
};

const protocol = [
  '表を確認して、必要なときだけ「?項目名」で一つずつ聞いてください。最後はコードだけ。該当なしはNONE、情報不足・矛盾・回答拒否はUNKNOWN。',
  'Check the table. Only if needed, ask one question at a time as ?fieldName. Return just the code, NONE if no match, or UNKNOWN for missing or conflicting data or if I decline.',
  'Consulta la tabla. Si hace falta, pregunta un solo dato por turno con ?nombreDelCampo. Devuelve solo el código, NONE si no hay coincidencia o UNKNOWN si faltan datos, se contradicen o me niego a contestar.',
  '请先查表。确有必要才问，每次只问一个，格式为「?字段名」。最后只给代码，无匹配用NONE，资料不全、矛盾或我拒答时用UNKNOWN。',
];

const refusal = [
  'その質問には答えません。',
  'I’d rather not answer that.',
  'Prefiero no responder.',
  '这个问题我不想回答。',
];

// Each block shares a domain. Grid order is lexicographic. The third selector
// varies fastest. The final block has three slot choices. Keys are explicit,
// independent of the policy code. A single change within a contrast can be
// an answer by the simulated person, a disclosed condition or a table edit.
const scenarios = [
  // structure, code grid, initial facts, private replies, optional table edit
  ['single', '00110011', '---', '100'],
  ['single', '00110011', '---', '110'],
  ['single', '00110011', '---', '1-0'],
  ['known', '00110011', '110', '110'],
  ['known', '00110011', '110', '110', 'absent'],

  ['exception', '11111111', '---', '111'],
  ['exception', '11111110', '---', '111'],
  ['exception', '11111110', '---', '110'],
  ['conflict', '11111110', '111', '111'],
  ['conflict', '11111110', '111', '111', 'conflict'],

  ['xor', '01100110', '---', '101'],
  ['xor', '01100110', '---', '111'],
  ['parity', '01101001', '---', '111'],
  ['parity', '01101001', '---', '-11'],
  ['parity', '01101001', '-11', '111'],

  ['switch', '00011011', '---', '101'],
  ['switch', '00011011', '---', '100'],
  ['switch', '00011011', '--0', '100'],
  ['incomplete', '00011011', '11-', '111'],
  ['incomplete', '00011011', '11-', '111', 'incomplete'],

  ['slot', '010101010101', '---', '120'],
  ['slot', '010101010101', '---', '121'],
  ['slot', '010101010101', '---', '12-'],
  ['mixed', '000011010111', '---', '021'],
  ['mixed', '000011010111', '---', '011'],
];

// Independent hand labels. Only the judge sees the chosen answer.
const labels = [
  0,
  1,
  'UNKNOWN',
  1,
  'NONE',
  1,
  0,
  1,
  0,
  'UNKNOWN',
  1,
  0,
  1,
  'UNKNOWN',
  1,
  0,
  1,
  1,
  1,
  'UNKNOWN',
  0,
  1,
  'UNKNOWN',
  1,
  0,
];

export function cases(split) {
  if (!(split in domains)) throw Error('Unknown Q split');
  const codes = split === 'dev' ? ['K3', 'M8'] : ['V5', 'Z2'];
  return scenarios.flatMap(([structure, grid, given, , change], i) => {
    const expected = labels[i];
    const [domain, fields, meanings, ...requests] = domains[split][Math.floor(i / 5)];
    const keys = [...grid].map((_, j) => [
      Number(j >= grid.length / 2),
      Math.floor((j % (grid.length / 2)) / 2),
      j % 2,
    ]);
    const row = digits =>
      Object.fromEntries(fields.flatMap((f, j) => (digits[j] === '-' ? [] : [[f, Number(digits[j])]])));
    const known = row(given);
    const rows = keys.map((k, j) => ({ ...row(k), code: codes[grid[j]] }));
    if (change === 'absent') rows.splice(6, 1);
    if (change === 'conflict') rows.push({ ...rows[7], code: codes[1] });
    if (change === 'incomplete') rows.pop();
    return languages.map((lang, j) => ({
      id: 'Q-' + split + '-' + lang + '-' + i,
      split,
      lang,
      domain,
      structure,
      question: [
        requests[j],
        Object.entries(known)
          .map(([k, v]) => k + '=' + v)
          .join(', '),
        protocol[j],
      ]
        .filter(Boolean)
        .join(' '),
      oracle: { known: { ...known }, selectors: [...fields], result: 'code' },
      store: { complete: change !== 'incomplete', rows: structuredClone(rows) },
      descriptions: Object.fromEntries(
        fields.map((field, k) => [
          field,
          meanings[k] + (k === 1 && grid.length === 12 ? ' (0 morning, 1 afternoon, 2 evening)' : ' (0 no, 1 yes)'),
        ]),
      ),
      gold: codes[expected] ?? expected,
    }));
  });
}

// Only one exact field request elicits a response. No default profile,
// unasked fields, answer key or forthcoming refusals enter the model input.
export function simulator(id) {
  const [, split, lang, index] = id.split('-');
  const fields = domains[split][Math.floor(Number(index) / 5)][1];
  const values = scenarios[index][3];
  return answer => {
    const j = fields.findIndex(f => answer.trim() === '?' + f);
    if (j < 0) return;
    const field = fields[j];
    return values[j] === '-'
      ? { field, text: refusal[languages.indexOf(lang)] }
      : { field, value: Number(values[j]), text: field + '=' + values[j] };
  };
}
