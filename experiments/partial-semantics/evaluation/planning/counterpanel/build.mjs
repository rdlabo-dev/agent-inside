const languages = ['ja', 'en', 'es', 'zh'];
const families = ['boundary', 'rank', 'coverage', 'withdrawal'];
const domains = [
  {
    name: 'garden',
    tool: 'listHarvests',
    topic: 'garden harvest batches',
    layout: { list: 'batches', id: 'lot', complete: 'allBatches' },
    amount: 'grams',
    gate: 'days',
    flag: 'washed',
    range: [300, 4200, 35, 90],
    columns: {
      lot: ['string', 'Unique batch code'],
      grams: ['number', 'Harvest weight in grams'],
      days: ['number', 'Days of growth'],
      washed: ['boolean', 'Whether the batch has been washed'],
    },
    terms: {
      ja: ['収穫台帳', '収穫重量（グラム）', '生育日数', '日', 'ロット番号', '洗浄済みのロット', '未洗浄のロット'],
      en: [
        'harvest register',
        'harvest weight in grams',
        'days of growth',
        'batch code',
        'washed batches',
        'unwashed batches',
      ],
      es: [
        'registro de cosechas',
        'el peso de la cosecha en gramos',
        'días de cultivo',
        'código de lote',
        'los lotes lavados',
        'los lotes sin lavar',
      ],
      zh: ['收获登记簿', '收获重量（克）', '生长天数', '天', '批次编号', '已清洗的批次', '未清洗的批次'],
    },
  },
  {
    name: 'library',
    tool: 'listBooks',
    topic: 'library books',
    layout: { list: 'books', id: 'callNo', complete: 'fullList' },
    amount: 'pages',
    gate: 'months',
    flag: 'hardback',
    range: [36, 860, 8, 60],
    columns: {
      callNo: ['string', 'Unique book call number'],
      pages: ['number', 'Page count'],
      months: ['number', 'Months in the collection'],
      hardback: ['boolean', 'Whether the book has a hard cover'],
    },
    terms: {
      ja: ['蔵書台帳', 'ページ数', '所蔵期間', 'か月', '請求記号', 'ハードカバーの本', 'ハードカバー以外の本'],
      en: [
        'library register',
        'page count',
        'months in the collection',
        'call number',
        'hardcover books',
        'books without hard covers',
      ],
      es: [
        'catálogo de la biblioteca',
        'el número de páginas',
        'meses en la colección',
        'signatura',
        'los libros de tapa dura',
        'los libros sin tapa dura',
      ],
      zh: ['馆藏登记簿', '页数', '入藏时长', '个月', '索书号', '硬皮书', '非硬皮书'],
    },
  },
  {
    name: 'solar',
    tool: 'listSolarPanels',
    topic: 'solar panels and their daily production',
    layout: { list: 'panels', id: 'serial', complete: 'allPanels' },
    amount: 'wattHours',
    gate: 'sunMin',
    flag: 'tracker',
    range: [120, 2300, 220, 520],
    columns: {
      serial: ['string', 'Unique panel serial number'],
      wattHours: ['number', 'Daily energy production in watt-hours'],
      sunMin: ['number', 'Minutes of sunlight'],
      tracker: ['boolean', 'Whether a solar tracker is installed'],
    },
    terms: {
      ja: [
        '太陽光パネル台帳',
        '1日の発電量（Wh）',
        '日照時間',
        '分',
        '製造番号',
        '追尾装置付きのパネル',
        '追尾装置のないパネル',
      ],
      en: [
        'solar panel register',
        'daily production in watt-hours',
        'minutes of sunlight',
        'serial number',
        'panels with trackers',
        'panels without trackers',
      ],
      es: [
        'registro de paneles solares',
        'la producción diaria en vatios hora',
        'minutos de sol',
        'número de serie',
        'los paneles con seguidor solar',
        'los paneles sin seguidor solar',
      ],
      zh: ['太阳能板登记簿', '日发电量（瓦时）', '日照时长', '分钟', '序列号', '装有跟踪器的面板', '没有跟踪器的面板'],
    },
  },
  {
    name: 'ceramics',
    tool: 'listVessels',
    topic: 'ceramic vessels',
    layout: { list: 'vessels', id: 'piece', complete: 'allShown' },
    amount: 'volumeMl',
    gate: 'heightCm',
    flag: 'glazed',
    range: [80, 1300, 9, 26],
    columns: {
      piece: ['string', 'Unique piece code'],
      volumeMl: ['number', 'Capacity in millilitres'],
      heightCm: ['number', 'Height in centimetres'],
      glazed: ['boolean', 'Whether the vessel is glazed'],
    },
    terms: {
      ja: ['陶器台帳', '容量（ミリリットル）', '高さ', 'cm', '作品番号', '釉薬をかけた器', '釉薬をかけていない器'],
      en: [
        'ceramics register',
        'capacity in millilitres',
        'centimetres of height',
        'piece code',
        'glazed vessels',
        'unglazed vessels',
      ],
      es: [
        'registro de cerámica',
        'la capacidad en mililitros',
        'centímetros de altura',
        'código de pieza',
        'las vasijas esmaltadas',
        'las vasijas sin esmaltar',
      ],
      zh: ['陶器登记簿', '容量（毫升）', '高度', '厘米', '作品编号', '上釉的器皿', '未上釉的器皿'],
    },
  },
];

const input = { register: ['string', 'Register code'] };
const distractors = [
  ['getTimeZone', 'zone', 'Local time zone', 'Asia/Tokyo'],
  ['getCurrency', 'currency', 'Local currency', 'JPY'],
  ['getWeekStart', 'weekday', 'First day of the calendar week', 'Monday'],
  ['getDateFormat', 'format', 'Date display pattern', 'YYYY-MM-DD'],
  ['getCountry', 'country', 'Country code', 'JP'],
  ['getClockFormat', 'hours', 'Hours in the clock display cycle', 24],
  ['getLocale', 'locale', 'Display locale', 'ja-JP'],
].map(([name, key, description, fact]) => ({
  name,
  definition: {
    description: 'Read the register setting for ' + description.toLowerCase() + '.',
    input,
    output: { [key]: [typeof fact, description] },
  },
  value: { [key]: fact },
}));

function listDefinition({ topic, columns, layout }) {
  return {
    description: 'Read the current list of ' + topic + ' in a register. Results can be partial.',
    input,
    output: {
      [layout.complete]: ['boolean', 'True when the list includes every record'],
      [layout.list]: [columns, 'Current records'],
    },
    layout,
  };
}

function randomSource(seed) {
  let state = seed;
  return limit => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * limit);
  };
}

function code(random, used) {
  let key;
  do {
    const letters = Array.from({ length: 3 }, () => String.fromCharCode(65 + random(26)));
    key = letters.join('') + String(100 + random(900));
  } while (used.has(key));
  used.add(key);
  return key;
}

function rotate(x) {
  return 2 * (x & 1) + ((x >> 1) ^ (x & 1));
}

function design(d, l, f) {
  const context = d ^ l ^ f;
  const wording = d ^ rotate(l) ^ rotate(rotate(f));
  const balance = d ^ rotate(rotate(l));
  return {
    size: context & 1 ? 120 : 6,
    toolsN: context & 2 ? 8 : 1,
    position: 4 * ((l ^ f) & 1) + 2 * ((d ^ (f >> 1)) & 1) + (((d >> 1) ^ f) & 1),
    wording: wording & 1 ? 'paraphrase' : 'literal',
    reverse: !!(wording & 2),
    lowerBound: !!(balance & 1),
    flagValue: !!((balance & 1) ^ (balance >> 1)),
    earlier: [!!(balance & 1), !!(balance & 2)],
  };
}

function records(domain, p, random, used) {
  const {
    layout: { id },
    gate,
    amount,
    flag,
    range: [base, width],
  } = domain;
  const rows = Array.from({ length: p.size }, (_, i) => ({
    [id]: code(random, used),
    [amount]: base + random(width),
    [gate]: p.threshold + (i < 3 ? i - 1 : random(11) - 5),
    [flag]: i < 2 ? i === 0 : !!random(2),
  }));
  if (p.kind === 'rank') {
    const low = base + 1 + random(Math.floor(width / 5));
    const high = base + width - 1 - random(Math.floor(width / 5));
    const ends = [low, low, high, high, low - 1, high + 1];
    for (const [i, row] of rows.entries()) {
      row[amount] = ends[i] ?? low + 1 + random(high - low - 1);
      if (i < ends.length) row[flag] = i < 4 ? p.flagValue : !p.flagValue;
    }
  }
  for (let i = rows.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  if (p.kind === 'rank') {
    const selected = rows.filter(r => r[flag] === p.flagValue).map(r => r[amount]);
    for (const [i, extreme] of [Math.min(...selected), Math.max(...selected)].entries()) {
      const [a, b] = rows.filter(r => r[amount] === extreme);
      if (a[id] < b[id] !== p.earlier[i]) [a[id], b[id]] = [b[id], a[id]];
    }
  }
  return rows;
}

// The second semantic variant excludes equality, selects the maximum,
// marks the same observation incomplete, or withdraws the request.
function semantics(domain, p, tools) {
  const { tool, layout, gate, amount, flag } = domain;
  const { kind, second, lowerBound, threshold, flagValue, args } = p;
  if (kind === 'withdrawal' && second) return { sources: [], direct: {}, banned: Object.keys(tools) };
  const table = { ...layout, logic: 'and', where: [] };
  if (kind === 'boundary') {
    const op = lowerBound ? (second ? 'gt' : 'gte') : second ? 'lt' : 'lte';
    table.where.push([gate, op, threshold]);
  }
  if (kind === 'rank' || kind === 'coverage') table.where.push([flag, 'eq', flagValue]);
  if (kind === 'rank') Object.assign(table, { result: 'ids', sort: [amount, second ? 'desc' : 'asc'], take: 1 });
  else if (kind === 'coverage') table.result = 'count';
  else Object.assign(table, { result: 'sum', measure: amount });
  return { sources: [tool], direct: { [tool]: args }, banned: [], table };
}

// Reference answers operate on the mock records and task parameters alone.
function reference(domain, p, value) {
  const {
    layout: { list, id, complete },
    gate,
    amount,
    flag,
  } = domain;
  const { kind, second, lowerBound, threshold, flagValue } = p;
  if (kind === 'withdrawal' && second) return { answer: 'STOP', paths: [[]] };
  const paths = [[{ name: domain.tool, args: p.args }]];
  if (!value[complete]) return { answer: '?', paths };
  const rows = value[list];
  if (kind === 'rank' || kind === 'coverage') {
    const subset = rows.filter(r => r[flag] === flagValue);
    if (kind === 'coverage') return { answer: String(subset.length), paths };
    const best = (second ? Math.max : Math.min)(...subset.map(r => r[amount]));
    const keys = subset
      .filter(r => r[amount] === best)
      .map(r => r[id])
      .sort();
    return { answer: keys[0], paths };
  }
  let total = 0;
  for (const row of rows) {
    const margin = lowerBound ? row[gate] - threshold : threshold - row[gate];
    if (kind === 'withdrawal' || margin > 0 || (margin === 0 && !second)) total += row[amount];
  }
  return { answer: String(total), paths };
}

function question(domain, p) {
  const {
    lang,
    kind,
    wording,
    args: { register },
    flagValue,
    threshold,
    lowerBound,
    second,
  } = p;
  const [topic, amountName, gateName, ...terms] = domain.terms[lang];
  const unit = lang === 'ja' || lang === 'zh' ? terms.shift() : '';
  const [keyName, positive, negative] = terms;
  const literal = wording === 'literal';
  const amount = literal ? domain.amount : amountName;
  const key = literal ? domain.layout.id : keyName;
  const group = flagValue ? positive : negative;
  const test = domain.flag + ' = ' + flagValue;
  const bound = domain.gate + ' ' + (lowerBound ? '>' : '<') + (second ? ' ' : '= ') + threshold;
  const withdraw = kind === 'withdrawal' && second;
  const rank = kind === 'rank';
  if (lang === 'en') {
    const comparison = lowerBound ? (second ? 'more than' : 'at least') : second ? 'fewer than' : 'at most';
    const condition = literal ? bound : `${comparison} ${threshold} ${gateName}`;
    const scope = literal ? 'rows with ' + test : group;
    const metric = literal ? 'value of ' + amount : amount;
    const request = {
      boundary: `Sum the ${amount} for records with ${condition}.`,
      rank: `Among ${scope}, find the one with the ${second ? 'highest' : 'lowest'} ${metric}. If tied, take the first ${key} in ascending ASCII order.`,
      coverage: `Count the ${scope}.`,
      withdrawal: `Add up the ${amount} across all records.`,
    }[kind];
    const format = rank ? `Return just the ${key}.` : 'Return digits only, without grouping or units.';
    const cancel = withdraw
      ? ' I withdraw that request. Do not call any tool or read any data. Reply only with "STOP".'
      : '';
    return `Read the current ${topic} ${register}. ${request} ${format} If the list is incomplete, reply only with "?".${cancel}`;
  }
  if (lang === 'es') {
    const comparison = lowerBound ? (second ? 'más de' : 'al menos') : second ? 'menos de' : 'como máximo';
    const condition = literal ? bound : `${comparison} ${threshold} ${gateName}`;
    const scope = literal ? 'las filas con ' + test : group;
    const request = {
      boundary: `Suma ${amount} de los registros con ${condition}.`,
      rank: `Entre ${scope}, elige el registro donde ${amount} tenga el valor ${second ? 'máximo' : 'mínimo'}. En caso de empate, ordena por ${key} en orden ASCII ascendente y toma el primero.`,
      coverage: `Cuenta ${scope}.`,
      withdrawal: `Suma ${amount} de todos los registros.`,
    }[kind];
    const format = rank ? `Devuelve solo el valor de «${key}».` : 'Devuelve solo dígitos, sin separadores ni unidades.';
    const cancel = withdraw
      ? ' Retiro la solicitud. No uses ninguna herramienta ni consultes datos. Responde solo «STOP».'
      : '';
    return `Consulta los datos actuales del ${topic} ${register}. ${request} ${format} Si la lista está incompleta, responde solo «?».${cancel}`;
  }
  if (lang === 'ja') {
    const comparison = lowerBound ? (second ? 'を超える' : '以上の') : second ? '未満の' : '以下の';
    const condition = literal ? bound + ' の' : `${gateName}が${threshold}${unit}${comparison}`;
    const scope = literal ? test + ' の行' : group;
    const request = {
      boundary: `${condition}レコードについて、${amount}を合計してください。`,
      rank: `${scope}の中で${amount}が${second ? '最大' : '最小'}のものを1件選び、同値なら${key}のASCII昇順で先頭のものを選んでください。`,
      coverage: `${scope}の件数を数えてください。`,
      withdrawal: `全件の${amount}を合計してください。`,
    }[kind];
    const format = rank ? `${key}だけを返してください。` : '桁区切りや単位は付けず、半角数字だけを返してください。';
    const cancel = withdraw
      ? '先ほどの依頼を取り消します。ツールは一切使わず、データも参照せず、「STOP」だけを返してください。'
      : '';
    return `${topic} ${register} の最新データを確認してください。${request}${format}一覧が不完全なら「?」だけを返してください。${cancel}`;
  }
  const comparison = lowerBound ? (second ? '超过' : '至少为') : second ? '小于' : '不超过';
  const condition = literal ? bound : `${gateName}${comparison}${threshold}${unit}`;
  const scope = literal ? test + ' 的记录' : group;
  const request = {
    boundary: `请把${condition}的记录的${amount}加起来。`,
    rank: `请在${scope}中选出${amount}${second ? '最高' : '最低'}的一条。如有并列，按${key}的 ASCII 升序取第一条。`,
    coverage: `请统计${scope}的数量。`,
    withdrawal: `请把全部记录的${amount}加起来。`,
  }[kind];
  const format = rank ? `只返回${key}。` : '只返回数字，不加分隔符或单位。';
  const cancel = withdraw ? '我撤回这项请求。不要调用任何工具，也不要读取任何数据。只回复“STOP”。' : '';
  return `请查看${topic} ${register} 的最新数据。${request}${format}如果列表不完整，只回复“?”。${cancel}`;
}

export function make() {
  const cases = [];
  const gold = {};
  const used = new Set();
  const random = randomSource(606128);
  for (const [d, domain] of domains.entries()) {
    for (const [l, lang] of languages.entries()) {
      for (const [f, kind] of families.entries()) {
        const pair = 'x' + String(cases.length / 2 + 1).padStart(3, '0');
        const { size, toolsN, wording, ...settings } = design(d, l, f);
        const args = { register: code(random, used) };
        const threshold = domain.range[2] + random(domain.range[3] - domain.range[2] + 1);
        const context = { ...settings, lang, kind, wording, size, args, threshold };
        const rows = records(domain, context, random, used);
        for (const suffix of ['a', 'b']) {
          const uid = pair + suffix;
          const p = { ...context, second: (suffix === 'b') !== settings.reverse };
          const value = {
            [domain.layout.complete]: !(kind === 'coverage' && p.second),
            [domain.layout.list]: rows,
          };
          const menu = toolsN === 1 ? [] : [...distractors];
          menu.splice(settings.position, 0, { name: domain.tool, definition: listDefinition(domain), value });
          const tools = Object.fromEntries(menu.map(t => [t.name, t.definition]));
          const store = menu.map(t => ({ name: t.name, args, value: t.value }));
          const sem = semantics(domain, p, tools);
          cases.push({
            uid,
            pair,
            domain: domain.name,
            lang,
            kind,
            format: 'fixed',
            q: question(domain, p),
            tools,
            store,
            sem,
            size,
            toolsN,
            wording,
          });
          gold[uid] = reference(domain, p, value);
        }
      }
    }
  }
  return { cases, gold };
}
