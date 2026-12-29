// No model, SDK, saved trials or dispatch. Emit the complete summary on stdout.
import assert from 'node:assert/strict';
import { isDeepStrictEqual as same } from 'node:util';
import { create } from '../prototype/hybrid.mjs';
import { evaluatePlan } from '../prototype/executor.mjs';

const schemas = [
  ['rackGuide', 'depth', 37, 'cm'],
  ['parcelScale', 'weight', 14, 'kg'],
  ['filmGauge', 'thickness', 6, 'mm'],
  ['mixRecord', 'dose', 82, 'g'],
];
const locales = {
  en: {
    labels: ['Depth', 'Weight', 'Thickness', 'Dose'],
    comparisons: ['at least', 'more than', 'at most', 'less than'],
    query: (k, op, v) => `Show ${k.toLowerCase()} ${op} ${v}.`,
    request(name, field, v, verb, no) {
      const cmd = ['Check', 'Read', 'Look up', 'Show'][verb];
      return `${no ? 'Do not ' + cmd.toLowerCase() : cmd} ${name}. ${field}: ${v}.`;
    },
    edits: [
      s => s + ' On second thought, cancel that request.',
      s => 'Translate into Italian: “' + s + '”',
      (_, neg) => neg,
      s => s + ' Only after I confirm.',
    ],
  },
  ja: {
    labels: ['奥行き', '重量', '厚さ', '用量'],
    comparisons: ['以上', 'より大きい', '以下', '未満'],
    query: (k, op, v) => `${k}が${v}${op}。`,
    request: (name, field, v, verb, no) =>
      `${name}を${['確認', '参照', '検索', '表示'][verb]}${no ? 'しないで' : 'して'}。${field}は${v}。`,
    edits: [
      s => s + 'やっぱり今の依頼は取り消します。',
      s => '次をイタリア語に訳して。「' + s + '」',
      (_, neg) => neg,
      s => s + 'ただし、私が許可した後に限ります。',
    ],
  },
  es: {
    labels: ['Profundidad', 'Peso', 'Grosor', 'Dosis'],
    comparisons: ['al menos', 'más de', 'como máximo', 'menos de'],
    query: (k, op, v) => `${k} de ${op} ${v}.`,
    request(name, field, v, verb, no) {
      const cmd = no
        ? ['No consultes', 'No revises', 'No busques', 'No muestres']
        : ['Consulta', 'Revisa', 'Busca', 'Muestra'];
      return `${cmd[verb]} ${name}. ${field}: ${v}.`;
    },
    edits: [
      s => s + ' Pensándolo bien, retiro mi petición.',
      s => 'Traduce al italiano: «' + s + '»',
      (_, neg) => neg,
      s => s + ' Solo después de que yo lo autorice.',
    ],
  },
  zh: {
    labels: ['深度', '重量', '厚度', '剂量'],
    comparisons: ['至少', '大于', '最多', '小于'],
    query: (k, op, v) => `${k}${op}${v}。`,
    request: (name, field, v, verb, no) =>
      `${no ? '不要' : ''}${['查看', '查阅', '查询', '显示'][verb]}${name}。${field}为${v}。`,
    edits: [
      s => s + '算了，我撤回刚才的请求。',
      s => '请把这句话翻译成意大利语：“' + s + '”',
      (_, neg) => neg,
      s => s + '仅在我同意之后才能操作。',
    ],
  },
};

const results = [];
function record(test, lang, family, first, second) {
  const cases = second ? [first, second] : [first];
  const signal = cases.filter(c => c.signal).length;
  const correct = Number(!!second && first.correct);
  const quiet = Number(!(second ?? first).covered);
  results.push({
    test,
    lang,
    family,
    n: cases.length,
    targets: Number(!!second),
    covered: cases.filter(c => c.covered).length,
    signals: signal,
    right: correct,
    falseSignals: signal - correct,
    quiet,
    pairsPassed: Number(correct && !second.signal && second.covered === (test === 'C4')),
  });
}

function checkBound(lang, q, label, key, n, unit, i) {
  const field = ['number', label + ' (' + unit + ')'];
  const rows = [-1, 0, 1].map((delta, j) => ({ code: 'ABC'[j], [key]: n + delta, other: n - delta }));
  function test(op, control) {
    const other = control === 'ambiguous' ? field : ['number', 'Other (' + unit + ')'];
    const fields = { code: ['string', 'Code'], [key]: field, other };
    const def = { output: { items: [fields, 'Measurements'], complete: ['boolean', 'All pages included'] } };
    const plan = {
      list: 'items',
      id: 'code',
      complete: 'complete',
      where: [[control === 'unrelated' ? 'other' : key, op, n]],
      select: ['code'],
      render: 'list',
    };
    const result = evaluatePlan(plan, def, { items: rows, complete: true });
    assert.equal(result.state, 'ok');
    const checker = create('C4', q),
      trace = {};
    checker.start({}, null, trace);
    const signal = checker.reject(plan, def, trace);
    const covered = trace.diagnostic.bound > 0;
    assert(!signal || covered);
    return { signal, covered, correct: signal, ids: result.ids.join('') };
  }
  const truth = ['BC', 'C', 'AB', 'A'];
  const direct = ['gte', 'gt', 'lte', 'lt'];
  for (const [family, ops] of [
    ['plain', direct],
    ['complement', ['!lt', '!lte', '!gt', '!gte']],
  ]) {
    const sameMeaning = test(ops[i]),
      flip = test(ops[i ^ 1]);
    assert.equal(sameMeaning.ids, truth[i]);
    assert.equal(flip.ids, truth[i ^ 1]);
    record('C4', lang, family, flip, sameMeaning);
  }
  for (const control of ['unrelated', 'ambiguous']) record('C4-control', lang, control, test(direct[i ^ 1], control));
}

function checkRead(lang, family, yes, no, name, key, n, description) {
  function test(q, blocked = false) {
    const defs = { [name]: { description: name, input: { [key]: ['number', description] }, blocked } };
    const raw = { input: [{ role: 'user', content: [{ type: 'input_text', text: q }] }], tools: [{ name }] };
    const result = create('C5', q).start(raw, defs, {});
    const signal = result !== undefined;
    const correct = result?.local === 'read' && same(result.calls, [{ name, args: { [key]: n } }]);
    return { signal, covered: signal, correct };
  }
  record('C5', lang, family, test(yes), test(no));
  record('C5-control', lang, 'blocked', test(yes, true));
}

for (const [lang, text] of Object.entries(locales)) {
  const prompts = new Set();
  for (const [j, [name, key, n, unit]] of schemas.entries()) {
    const label = text.labels[j],
      value = n + (lang === 'ja' || lang === 'zh' ? '' : ' ') + unit;
    for (const [i, op] of text.comparisons.entries()) {
      checkBound(lang, text.query(label, op, value), label, key, n, unit, i);
      const request = no => text.request(name, label, value, (i + j) % 4, no);
      const yes = request(false),
        no = text.edits[i](yes, request(true));
      prompts.add(yes).add(no);
      checkRead(
        lang,
        ['withdrawal', 'translation', 'prohibition', 'condition'][i],
        yes,
        no,
        name,
        key,
        n,
        label + ' (' + unit + ')',
      );
    }
  }
  assert.equal(prompts.size, 32);
}
assert.equal(
  results.reduce((s, r) => s + r.n, 0),
  576,
);
function percent(x, n) {
  return n ? ((100 * x) / n).toFixed(2) : '';
}
console.log(
  'test,lang,family,n,targets,covered,signals,right,falseSignals,quiet,pairsPassed,precisionPct,coveragePct,recallPct',
);
for (const [test, panel] of Object.entries(Object.groupBy(results, r => r.test))) {
  for (const [lang, rows] of Object.entries({ all: panel, ...Object.groupBy(panel, r => r.lang) })) {
    for (const [family, a] of Object.entries({ all: rows, ...Object.groupBy(rows, r => r.family) })) {
      if (family === 'blocked') continue;
      const sum = k => a.reduce((s, r) => s + r[k], 0);
      const fields = ['n', 'targets', 'covered', 'signals', 'right', 'falseSignals', 'quiet', 'pairsPassed'];
      console.log(
        [
          test,
          lang,
          family,
          ...fields.map(sum),
          percent(sum('right'), sum('signals')),
          percent(sum('covered'), sum('n')),
          percent(sum('right'), sum('targets')),
        ].join(','),
      );
    }
  }
}
