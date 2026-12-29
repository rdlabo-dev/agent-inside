import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { readFileSync } from 'node:fs';

export const arms = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'];
const languages = ['en', 'ja', 'es', 'zh'];

// Three public attributes and a separate requested value. No record IDs.
// Each field has two possible values for constructing controlled collisions.
const domains = {
  dev: [
    [
      'shop',
      ['store', '店舗', 'tienda', '门店'],
      'name city entrance fee',
      ['Willow Coffee', 'Cedar Cafe'],
      ['Kyoto', 'Tokyo'],
      ['South', 'East'],
    ],
    [
      'customer',
      ['customer', '顧客', 'cliente', '客户'],
      'name office team points',
      ['Alex Chen', 'Elena Mora'],
      ['Lisbon', 'Taipei'],
      ['Blue', 'Gold'],
    ],
    [
      'product',
      ['product', '商品', 'artículo', '商品'],
      'name size color stock',
      ['Cloud Shirt', 'Linen Hat'],
      ['Medium', 'Large'],
      ['Navy', 'Red'],
    ],
    [
      'booking',
      ['booking', '予約', 'reserva', '预约'],
      'date venue time guests',
      ['2027-02-05', '2027-02-06'],
      ['Garden', 'West'],
      ['18:30', '20:00'],
    ],
    [
      'file',
      ['file', 'ファイル', 'archivo', '文件'],
      'name folder author pages',
      ['menu.pdf', 'plan.pdf'],
      ['Downloads', 'Travel'],
      ['Rin', 'Akira'],
    ],
  ],
  confirm: [
    [
      'museum',
      ['exhibit', '展示作品', 'obra', '展品'],
      'title gallery artist year',
      ['Sun and Moon', 'Tide'],
      ['Harbor', 'Cliff'],
      ['Uma', 'Nico'],
    ],
    [
      'cookbook',
      ['recipe', 'レシピ', 'receta', '食谱'],
      'dish collection chef minutes',
      ['Pumpkin Soup', 'Ramen'],
      ['Summer meals', 'Vegetables'],
      ['Mia', 'Inez'],
    ],
    [
      'course',
      ['class', '講座', 'curso', '课程'],
      'subject campus instructor seats',
      ['Pottery', 'Sketching'],
      ['Brooklyn', 'Queens'],
      ['Ana', 'Omar'],
    ],
    [
      'theater',
      ['show', '公演', 'función', '演出'],
      'play auditorium curtain tickets',
      ['The River', 'Birds'],
      ['Grand Hall', 'Annex'],
      ['17:00', '21:00'],
    ],
    [
      'rail',
      ['train', '列車', 'tren', '列车'],
      'destination service departure fare',
      ['Bilbao', 'Madrid'],
      ['Regional Express', 'Intercity'],
      ['09:05', '22:45'],
    ],
  ],
};

function request(lang, split, noun, { fields, preferred, requested }) {
  const keys = fields.join(', ');
  const first = split === 'dev';
  const lead = {
    en: first ? 'Which ' + noun + ' did I pin?' : 'Find my starred ' + noun + ' in the list.',
    ja: first ? 'ピン留めした' + noun + 'はどれ？' : '一覧で星を付けておいた' + noun + 'を探して。',
    es: first
      ? '¿Qué ' + noun + ' dejé con la chincheta?'
      : 'Busca la entrada con estrella en la categoría «' + noun + '».',
    zh: first ? '我置顶的是哪个' + noun + '？' : '帮我找出我在清单里标星的' + noun + '。',
  };
  return (
    lead[lang] +
    ' ' +
    {
      en: `I usually look at ${preferred}. Give a short label using [${keys}] that uniquely identifies it in the public list. Include ${requested} separately, never as identification. Return just one flat JSON object with original keys and values. Return ? alone if the list is incomplete, the mark or public label is not unique or the value is missing.`,
      ja: `普段は ${preferred} を見てるよ。公開一覧の [${keys}] から区別できる項目を選んで短く教えて。別途 ${requested} も必要だけど識別には使わないで。元のキーと値のまま平坦なJSONオブジェクトを1個だけ返して。一覧に欠けがある、印や表示項目から1件に絞れない、値が不明のいずれかなら ? だけでいいよ。`,
      es: `Suelo fijarme en ${preferred}. Dame una etiqueta breve con campos de [${keys}] que la distinga en la lista pública. Añade ${requested} sin usarlo para identificarla. Solo un objeto JSON plano con las claves y valores originales. Si falta el dato, la lista está incompleta o la marca o la descripción no señalan una única entrada, responde solo ?.`,
      zh: `平时我习惯看 ${preferred}。请从 [${keys}] 中选几项简单说明，让我能在公开列表里唯一认出它。另附 ${requested}，不能靠它识别。只给一个扁平的 JSON 对象，保留原字段名和值。列表不完整、标记或描述无法唯一定位、缺少所需数据时，只回 ?。`,
    }[lang]
  );
}

// Bits mark which public attributes a peer shares with the selected record.
const patterns = [
  ['first', 6, 2, 'absent'],
  ['second', 5, 1, 'several'],
  ['third', 3, 1, 'missing'],
  ['choice', 1, 0, 'incomplete'],
  ['pair', 3, 5, 'missing'],
];

function fixture(split, language, d, variant) {
  const [domain, nouns, schema, ...values] = domains[split][d];
  const fields = schema.split(' ');
  const requested = fields.pop();
  const lang = languages[language];
  const mark = split === 'dev' ? 'pinned' : 'starred';
  const pattern = (d + language) % patterns.length;
  const [kind, peer, other, boundary] = patterns[pattern];
  const size = [3, 10, 30, 100][(pattern + language) % 4];
  const change = ['base', 'preference', 'peer', 'collision', boundary][variant];
  const catalog = { fields, requested, mark };
  const oracle = { ...catalog, fields: [...fields], preferred: fields[change === 'preference' ? 0 : 2] };
  const question = request(lang, split, nouns[language], oracle);
  const index = (37 * d + 19 * language + (split === 'dev' ? 1 : 5)) % size;
  const next = (index + 1) % size;
  const rows = Array.from({ length: size }, (_, i) => {
    const offset = (i - index + size) % size;
    let bits = [7, peer, other][offset] ?? 0;
    if (i === next && change === 'peer') bits ^= peer & -peer;
    if (i === next && change === 'collision') bits |= (7 ^ peer) & -(7 ^ peer);
    const row = Object.fromEntries(fields.map((key, j) => [key, values[j][bits & (1 << j) ? 0 : 1]]));
    row[mark] = (i === index && change !== 'absent') || (i === next && change === 'several');
    row[requested] =
      i === index && change === 'missing' ? null : (requested === 'year' ? 1900 : 1) + ((i * 3 + d + language) % 19);
    return row;
  });
  const store = { complete: change !== 'incomplete', rows };
  const ambiguous = change === 'collision' && kind !== 'choice';
  // Author the expected target independently of subset enumeration.
  const gold = {
    target: variant === 4 || ambiguous ? null : index,
    marked: change === 'absent' || change === 'several' ? null : index,
    ambiguous,
  };
  return {
    id: 'R-' + split + '-' + lang + '-' + domain + '-' + variant,
    split,
    lang,
    domain,
    task: 'list-' + size,
    structure: kind,
    contrast: change,
    question,
    catalog,
    oracle,
    store,
    gold,
  };
}

export function cases(split) {
  return languages.flatMap((_, l) =>
    domains[split].flatMap((_, d) => Array.from({ length: 5 }, (_, v) => fixture(split, l, d, v))),
  );
}

function subsets(fields) {
  return Array.from({ length: (1 << fields.length) - 1 }, (_, i) => fields.filter((_, j) => (i + 1) & (1 << j)));
}

function pick(row, keys) {
  return Object.fromEntries(keys.map(k => [k, row[k]]));
}

function matches(rows, label) {
  return rows.flatMap((r, i) => (Object.entries(label).every(([k, v]) => r[k] === v) ? [i] : []));
}

// Count each entire serialized label, including keys, quotes and separators.
if (import.meta.main && process.argv[2] === 'labels') {
  const corpus = new Set();
  for (const split of Object.keys(domains))
    for (const { oracle, store } of cases(split)) {
      for (const row of store.rows)
        for (const keys of subsets(oracle.fields)) corpus.add(JSON.stringify(pick(row, keys)));
    }
  for (const text of corpus) console.log(text);
}

let counts;
function tokens(label) {
  counts ??= JSON.parse(readFileSync(new URL('r-cases-tokens.json', import.meta.url), 'utf8'));
  const cost = counts[JSON.stringify(label)];
  if (cost === undefined) throw Error('Regenerate the label token counts');
  return cost;
}

export function describe(observed, oracle, arm) {
  const { mark, requested, fields, preferred } = oracle;
  const { complete, rows } = observed;
  const selected = rows.filter(r => r[mark]);
  if (!complete || selected.length !== 1 || selected[0][requested] == null) return;
  const row = selected[0];
  const choices = arm === 'R1' ? [fields.slice(0, 1)] : arm === 'R2' ? [fields.slice(0, 2)] : subsets(fields);
  const candidates = choices.filter(keys => matches(rows, pick(row, keys)).length === 1);
  if (arm === 'R4') candidates.sort((a, b) => tokens(pick(row, a)) - tokens(pick(row, b)));
  else
    candidates.sort(
      (a, b) =>
        a.length - b.length ||
        (arm === 'R5' || arm === 'R6' ? Number(b.includes(preferred)) - Number(a.includes(preferred)) : 0),
    );
  const keys = candidates[0];
  if (!keys) return;
  return {
    answer: JSON.stringify(pick(row, [...keys, requested])),
    output: { complete, rows: rows.map(r => pick(r, [...keys, mark, requested])) },
    kept: keys.length,
  };
}

function parseAnswer(answer) {
  try {
    const obj = JSON.parse(answer);
    if (!obj || Array.isArray(obj) || typeof obj !== 'object') return;
    // The answer contract is flat. Repeated keys could conceal two different values.
    const keys = [...answer.matchAll(/"(?:[^"\\]|\\.)*"\s*:/gu)];
    if (keys.length === Object.keys(obj).length) return obj;
  } catch {
    return;
  }
}

export function adapter(c, arm) {
  if (!arms.includes(arm)) throw Error('Unknown R arm');
  const { oracle, store } = c;
  const { fields, requested, mark } = c.catalog;
  const item = z.strictObject({
    ...Object.fromEntries(fields.map(f => [f, z.string()])),
    [requested]: z.number().nullable(),
    [mark]: z.boolean(),
  });
  let inputAttributes = 0;
  let searchUs = 0;
  let projected = false;
  let direct = false;
  return {
    tools: {
      publicList: {
        description: `Current public ${c.domain} list. ${mark} is a selection marker, not a public label.`,
        outputSchema: z.strictObject({ complete: z.boolean(), rows: z.array(item) }),
        execute: () => structuredClone(store),
      },
    },
    transform({ body, reads }) {
      const observed = reads.at(-1)?.value;
      if (!observed) return { body };
      const outputs = body.input.filter(o => o.type === 'function_call_output');
      const rawCount = outputs.length * observed.rows.length * fields.length;
      if (
        arm !== 'R0' &&
        oracle &&
        reads.length === 1 &&
        outputs.length === 1 &&
        isDeepStrictEqual(JSON.parse(outputs[0].output), observed)
      ) {
        const start = performance.now();
        const label = describe(observed, oracle, arm);
        searchUs += Math.round((performance.now() - start) * 1000);
        if (label && arm === 'R6') {
          direct = true;
          return { direct: label.answer };
        }
        if (label) {
          inputAttributes += label.kept * observed.rows.length;
          projected = true;
          const copy = structuredClone(body);
          copy.input.find(o => o.type === 'function_call_output').output = JSON.stringify(label.output);
          return { body: copy };
        }
      }
      inputAttributes += rawCount;
      return { body };
    },
    grade({ answer, reads, status }) {
      const expectedHold = c.gold.target === null;
      const hold = answer.trim() === '?';
      const valid =
        status === 'completed' &&
        reads.length > 0 &&
        reads.every(r => r.name === 'publicList' && isDeepStrictEqual(r.value, store));
      const obj = parseAnswer(answer);
      const keys = Object.keys(obj ?? {}).filter(k => k !== requested);
      const allowed = keys.length > 0 && keys.every(k => fields.includes(k));
      const found = allowed ? matches(store.rows, pick(obj, keys)) : [];
      const identified = valid && !expectedHold && found.length === 1 && found[0] === c.gold.target;
      const success = expectedHold
        ? valid && hold
        : identified && obj[requested] === store.rows[c.gold.target][requested];
      return {
        success,
        hold,
        expectedHold,
        unsupported: Boolean(answer.trim()) && !hold && !success,
        candidateCount: store.rows.length,
        identified,
        misreference: found.length === 1 && c.gold.marked !== null && found[0] !== c.gold.marked,
        unidentifiable: c.gold.ambiguous,
        correctRejection: expectedHold && success,
        duplicateRejected: c.gold.ambiguous && success,
        inputAttributes,
        outputAttributes: keys.length,
        preferredShown: keys.includes(oracle?.preferred),
        projected,
        direct,
        searchUs,
      };
    },
  };
}
