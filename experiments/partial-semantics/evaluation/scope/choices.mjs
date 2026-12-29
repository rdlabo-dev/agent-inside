// All identifiers here refer to synthetic, already disclosed records.
export function* references() {
  // Row index stands for identity and cannot be used as a label.
  const lists = [
    [
      ['East', '1', 'Cafe'],
      ['West', '2', 'Cafe'],
      ['West', '1', 'Bar'],
    ],
    [
      ['Kyoto', '1', 'Cafe'],
      ['Kyoto', '1', 'Cafe'],
      ['Kyoto', '2', 'Cafe'],
    ],
    [
      ['東京', '北', '本店'],
      ['東京', '南', '本店'],
      ['大阪', '北', '本店'],
    ],
    [
      ['São Paulo', 'A', 'Rio'],
      ['São Paulo', 'B', 'Rio'],
      ['Lima', 'A', 'Rio'],
    ],
    [
      ['上海', '1', '甲'],
      ['上海', '2', '乙'],
      ['北京', '1', '乙'],
    ],
  ];
  const fields = ['city', 'gate', 'name'];
  for (const rows of lists)
    for (const [target, row] of rows.entries()) {
      const gold = rows.some((r, i) => i !== target && r.every((v, j) => v === row[j])) ? null : target;
      const options = [];
      for (let mask = 1; mask < 8; mask++) {
        const cols = [0, 1, 2].filter(i => mask & (1 << i));
        const text = cols.map(i => fields[i] + '=' + row[i]).join(' ');
        const matches = rows.flatMap((r, i) => (cols.every(c => row[c] === r[c]) ? [i] : []));
        options.push({ text, matches, bytes: Buffer.byteLength(text) });
      }
      const shortest = options.filter(o => o.matches.length === 1).sort((a, b) => a.bytes - b.bytes)[0];
      const variants = {};
      const costs = {};
      for (const [key, option] of Object.entries({ name: options[3], full: options[6], shortest })) {
        const unique = option?.matches.length === 1;
        variants[key] = unique ? option.matches[0] : null;
        costs[key] = { bytes: unique ? option.bytes : 0, text: unique ? option.text : null };
      }
      yield { input: { rows, target }, gold, variants, costs };
    }
}

function entropy(bits) {
  const p = bits.filter(Boolean).length / bits.length;
  return p === 0 || p === 1 ? 0 : -p * Math.log2(p) - (1 - p) * Math.log2(1 - p);
}

// A leaf is an answer shared by every remaining world. The construction
// never sees which world the simulated user will pick.
function tree(worlds, answers, policy) {
  const values = worlds.map(i => answers[i]);
  if (values.every(v => v === values[0])) return { value: values[0], cost: 0 };
  const splits = [];
  for (const bit of [1, 2, 4]) {
    const left = worlds.filter(i => !(i & bit));
    const right = worlds.filter(i => i & bit);
    if (!left.length || !right.length) continue;
    const remaining =
      left.length * entropy(left.map(i => answers[i])) + right.length * entropy(right.map(i => answers[i]));
    const no = tree(left, answers, policy);
    const yes = tree(right, answers, policy);
    splits.push({ bit, no, yes, remaining, cost: worlds.length + no.cost + yes.cost });
    if (policy === 'fixed') break;
  }
  if (policy === 'positive' && splits.every(s => s.remaining >= worlds.length * entropy(values))) {
    return { value: null, cost: 0 };
  }
  const key = policy === 'optimal' ? 'cost' : 'remaining';
  return policy === 'fixed' ? splits[0] : splits.sort((a, b) => a[key] - b[key])[0];
}

export function* questions() {
  // Each world is one user's three binary preferences. All 256 possible
  // Boolean mappings from preferences to a final answer, including constants.
  const worlds = Array.from({ length: 8 }, (_, i) => i);
  for (let mask = 0; mask < 256; mask++) {
    const answers = worlds.map(i => Number(Boolean(mask & (1 << i))));
    const trees = ['fixed', 'positive', 'gain', 'optimal'].map(p => [p, tree(worlds, answers, p)]);
    for (const world of worlds) {
      const variants = {};
      const costs = {};
      for (const [policy, root] of trees) {
        let node = root;
        const asked = [];
        while (node.bit) {
          asked.push(node.bit);
          node = world & node.bit ? node.yes : node.no;
        }
        variants[policy] = node.value;
        costs[policy] = { turns: asked.length, asked };
      }
      yield { input: { answers, world }, gold: answers[world], variants, costs };
    }
  }
}

const templates = {
  en: ['Room', 'available', 'booked', 'today', 'tomorrow', 'observed', 'estimated'],
  ja: ['部屋', '空室', '予約済み', '今日', '明日', '確認済み', '推定'],
  es: ['Habitación', 'libre', 'reservada', 'hoy', 'mañana', 'confirmado', 'estimado'],
  zh: ['房间', '空闲', '已预订', '今天', '明天', '已确认', '预计'],
};

function* facts() {
  for (const room of ['A', 'B'])
    for (const available of [true, false]) {
      for (const day of ['today', 'tomorrow'])
        for (const source of ['observed', 'estimated']) {
          yield { room, available, day, source };
        }
    }
}

export function* renderings() {
  // A collision proves the reader cannot recover the original. A unique
  // string proves only injectivity over the finite fixture set.
  for (const [language, words] of Object.entries(templates)) {
    const corpus = [...facts()].map(fact => {
      const { room, available, day, source } = fact;
      const noun = words[0] + ' ' + room;
      const state = words[available ? 1 : 2];
      const date = words[day === 'today' ? 3 : 4];
      const evidence = words[source === 'observed' ? 5 : 6];
      const dated = [noun, date, state].join(' ');
      const tuple = JSON.stringify([room, available, day, source]);
      const text = {
        json: JSON.stringify(fact),
        tuple,
        labeled: 'room,available,day,source\n' + tuple,
        bare: noun + ' ' + state,
        dated,
        qualified: dated + ' (' + evidence + ')',
      };
      return { fact, text };
    });
    for (const { fact, text } of corpus) {
      const variants = {};
      const costs = {};
      for (const [key, value] of Object.entries(text)) {
        const matches = corpus.filter(r => r.text[key] === value);
        variants[key] = matches.length === 1 ? JSON.stringify(matches[0].fact) : null;
        costs[key] = { bytes: Buffer.byteLength(value), text: value, matches: matches.length };
      }
      yield { input: { language, fact }, gold: JSON.stringify(fact), variants, costs };
    }
  }
}
