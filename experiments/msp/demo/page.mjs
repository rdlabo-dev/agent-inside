import { createParser } from '../msp.mjs';
import { descriptions, render } from '../field-hints.mjs';
import { singleMeasurement, conversionLines } from '../measurement.mjs';
import { tokens } from '../meter/tokenizer.mjs';
import { open } from '../golf/wasm.mjs';
import phrase from '../dist/phrase.mjs';
import rules from '../dist/rules.mjs';
import selected from '../dist/selected.mjs';
import preserved from '../dist/preserved.mjs';
import windowParser from '../dist/window.mjs';
import property from '../dist/property.mjs';

const { document, Node, Option } = globalThis;
const data = import.meta.msp;
function $(id) {
  return document.getElementById(id);
}
function children(el, ...items) {
  el.replaceChildren(...items);
  return el;
}
function el(name, text, cl) {
  const x = document.createElement(name);
  if (text !== undefined) x.textContent = text;
  if (cl) x.className = cl;
  return x;
}
function code(text) {
  return el('code', text);
}
function fmt(n) {
  return n == null ? '—' : n.toLocaleString('en-US');
}
function pct(n) {
  return n == null ? '—' : (100 * n).toFixed(1) + '%';
}
function table(head, rows, style = '') {
  const t = el('table', undefined, style);
  function row(where, what, tag) {
    let tr = el('tr');
    for (const item of what) {
      let td = el(tag);
      if (item instanceof Node) {
        td.className = 'code';
        td.append(item);
      } else td.textContent = item;
      tr.append(td);
    }
    where.append(tr);
    return tr;
  }
  row(t.createTHead(), head, 'th');
  const body = t.createTBody();
  for (const r of rows) row(body, r, 'td');
  return children(el('div', undefined, 'scroll'), t);
}
function options(id, values, fn) {
  for (const [value, name] of Object.entries(values)) $(id).append(new Option(name, value));
  $(id).onchange = fn;
}
function mark(parent, b) {
  for (const button of parent.children) button.setAttribute('aria-pressed', String(button === b));
}
for (const b of document.querySelectorAll('nav button')) {
  b.onclick = () => {
    mark(b.parentElement, b);
    for (const s of document.querySelectorAll('main>section')) s.hidden = s.id !== b.dataset.show;
  };
}
$('licenses').textContent = data.licenses;
function bytes(key) {
  return Uint8Array.from(atob(data.wasm[key]), c => c.charCodeAt(0));
}
const parse = createParser(bytes('equation'));
const fieldNames = ['tool', 'key', 'description', 'raw', 'question', 'condition'];
function example(id, rows, fn) {
  for (const [label, ...values] of rows) {
    const b = el('button', label);
    b.onclick = () => {
      mark($(id), b);
      fn(...values);
    };
    $(id).append(b);
  }
  $(id).firstElementChild.click();
}
function showFields() {
  const [name, key, description, raw, q, rule] = fieldNames.map(id => $(id).value);
  document.querySelector('#fields h1').textContent =
    key === 'length' ? 'この値は、何の長さ？' : 'この値は、何を表している？';
  const dest = children($('field-result'));
  children($('cost-table'));
  try {
    if (!name || !key || !q) throw Error('ツール名、項目名、質問を指定してください。');
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      throw Error('戻り値を有効なJSONにしてください。');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, key))
      throw Error('戻り値に同じ名前の項目がありません。');
    if (key === 'length' && value[key] === 120)
      document.querySelector('#fields h1').textContent = 'この 120 は、何の長さ？';
    const visible = new Map([[name, { properties: { [key]: { description } } }]]);
    const reads = [{ name, value }],
      notes = descriptions(visible, reads);
    const field = parse.field(key, description);
    const literal = el('div', undefined, 'receipt');
    literal.append(el('span', 'ツールの戻り値を保持'), raw);
    dest.append(literal, el('h3', name + '.' + key));
    const info = el('dl');
    for (const [slot, term] of Object.entries({ entity: '対象', unit: '単位', modifier: '修飾語' })) {
      info.append(el('dt', term + ' · ' + slot), el('dd', field?.meaning[slot] ?? '—'));
    }
    const golf = property(key, description);
    const parity = JSON.stringify(golf) === JSON.stringify(field?.meaning);
    dest.append(
      info,
      el(
        'p',
        (!field ? '解析を保留し、元の説明を使います。' : '') +
          (parity
            ? '996 B 版とWasm版の結果は一致しています。'
            : '996 B 版とWasm版で差があります。ここではWasm版を表示します。'),
      ),
    );
    const single = singleMeasurement(notes, reads, parse.field);
    const eq = single && parse.equation(q, single.unit);
    dest.append(el('h3', '質問中の量と記録単位'), eq ? el('div', eq, 'metric') : el('p', '追加の換算式はありません。'));
    if (rule) {
      const result = single && parse.compareDecimal(String(value[key]), single.unit, rule);
      const op = { ge: '≥', le: '≤', gt: '>', lt: '<' };
      dest.append(el('h3', '別途指定した条件での比較'));
      if (result) {
        dest.append(el('div', '条件 ' + op[result.operator] + ' ' + result.threshold + ' ' + single.unit, 'metric'));
        dest.append(
          el(
            'p',
            '記録値 ' +
              value[key] +
              ' ' +
              single.unit +
              (result.matches ? ' は条件を満たします。' : ' は条件を満たしません。'),
            result.matches ? 'good' : 'bad',
          ),
        );
      } else dest.append(el('p', '判定を保留します。単位や条件、補足項目を確認してください。', 'bad'));
      dest.append(el('p', '比較条件と判定はモデルへの入力に含めません。'));
    }
    const methods = conversionLines(notes, reads, q, parse);
    const rows = [
      ['② 原文', render(notes, parse.field, 'nestedOriginal')],
      ['④ 構造化', render(notes, parse.field, 'nestedObject')],
      ['短縮文', render(notes, parse.field, 'nestedCompact')],
      ['原文＋換算', methods.convert],
      ['短縮＋換算', methods.short],
      ['平坦なキー', methods.flat],
      ['平坦＋短縮＋換算', methods.lean],
    ];
    const base = tokens(q);
    $('cost-table').append(
      table(
        ['方式', code('lookupDescriptions などの追加行'), '追加トークン'],
        rows.map(([k, line]) => [k, code(line.trimEnd() || '追加なし'), fmt(tokens(line + q) - base)]),
        'cost',
      ),
    );
    $('cost-table').append(
      el('p', '元の質問は ' + base + ' トークンです。ツールの戻り値や会話の共通部分は各方式で変わりません。'),
    );
  } catch (e) {
    dest.append(el('p', e.message, 'bad'));
  }
}
for (const id of fieldNames)
  $(id).oninput = () => {
    mark($('examples'));
    showFields();
  };
example(
  'examples',
  [
    ...['ミリ', 'センチ'].map((term, i) => [
      'ひも・' + (i ? 'cm' : 'mm'),
      'getCord',
      'length',
      'length は巻きに残っているひもの全長を' + term + 'メートルで記録した値です。',
      '{"length":120}',
      '長さ120cmのひもを1本取れますか？',
      '120cm以上',
    ]),
    [
      '商品・英語',
      'getProduct',
      'length',
      'Total length of the product in centimeters.',
      '{"length":120}',
      'Is the length over 1.2 m?',
      'over 1.2 m',
    ],
    [
      '例外あり',
      'getCord',
      'length',
      '商品の全長をcmで表す。ただし一部はmm。',
      '{"length":120}',
      '長さ120cm以上ですか？',
      '120cm以上',
    ],
    [
      '店頭価格',
      'register',
      'priceJPY',
      '店頭価格は消費税込みです。',
      '{"priceJPY":3480}',
      '店頭価格と、税込か税抜かを教えてください。',
      '',
    ],
    [
      '定義と補足が矛盾',
      'getCord',
      'length',
      'ひもの全長をmmで表す。',
      '{"length":120,"note":"単位はcm"}',
      '長さ120cm以上ですか？',
      '120cm以上',
    ],
  ],
  (...vals) => {
    fieldNames.forEach((id, i) => ($(id).value = vals[i]));
    showFields();
  },
);

const parsers = { phrase, rules, selected, preserved, window: windowParser };
const graph = createParser(bytes('msp'));
const langs = {
  en: '英語',
  fr: 'フランス語',
  de: 'ドイツ語',
  es: 'スペイン語',
  ja: '日本語',
  zh: '中国語',
  ko: '韓国語',
  th: 'タイ語',
  vi: 'ベトナム語',
  ar: 'アラビア語',
  he: 'ヘブライ語',
  hi: 'ヒンディー語',
  bn: 'ベンガル語',
  tr: 'トルコ語',
  fi: 'フィンランド語',
};
const engineNames = {
  msp: 'Rust / Wasm・グラフ',
  phrase: 'JS・単一の句',
  window: 'JS・文中の数量',
  one: 'Wasm・単一の句',
  inline: 'Wasm・文中の単位',
  tiny: 'Wasm・短句',
  rules: 'JS・手書きルール',
  selected: 'JS・ルール削減',
  preserved: 'JS・例を保持して削減',
  micro: 'Wasm・10 KB',
  small: 'Wasm・小型',
};
for (const k of ['one', 'inline', 'tiny', 'micro', 'small']) parsers[k] = open(bytes(k));
function showText() {
  const s = $('sentence').value,
    k = $('engine').value;
  const out = children($('relations'));
  const g = k === 'msp' ? graph(s) : parsers[k](s);
  const edges = k === 'msp' ? g.edges.map(e => [e.relation, g.nodes[e.from].span, g.nodes[e.to].span, e.evidence]) : g;
  const raw = new TextEncoder().encode(s),
    decode = new TextDecoder();
  const part = ([a, b]) => decode.decode(raw.slice(a, b)) + '  [' + a + ', ' + b + ')';
  out.append(
    el(
      'h3',
      fmt(raw.length) + ' B　·　' + edges.length + ' 件の関係' + (g.nodes ? '　·　' + g.nodes.length + ' ノード' : ''),
    ),
  );
  if (!edges.length) out.append(el('p', '関係は確定していません。数値だけを抽出した場合は、下のJSONで確認できます。'));
  for (const [relation, left, right, evidence] of edges.slice(0, 40)) {
    const flow = el('div', undefined, 'flow');
    flow.append(code(part(left)), el('b', relation + ' →'), code(part(right)));
    if (evidence) flow.append(el('small', evidence));
    out.append(flow);
  }
  if (edges.length > 40) out.append(el('p', '先頭40件を表示しています。すべての結果はJSONで確認できます。'));
  out.append(children(el('details'), el('summary', '解析結果のJSON'), el('pre', JSON.stringify(g, null, 2))));
  const stats = data.budget[k];
  const scored = (lang, v) => [lang, fmt(v.tp), fmt(v.fp), fmt(v.fn), pct(v.precision), pct(v.recall)];
  const t = table(
    ['言語', '正解', '誤り', '見逃し', '適合率', '再現率'],
    [scored('合計', stats.total), ...Object.entries(stats.byLanguage).map(([lang, v]) => scored(langs[lang], v))],
  );
  t.querySelector('tbody tr').className = 'strong';
  children($('lang-table'), t);
  if (k === 'inline')
    $('lang-table').append(
      el(
        'p',
        'この450文では20件を抽出し、誤り0件。dev全体の全出力を事後に点検すると、178件中7件の誤りがありました。',
        'bad',
      ),
    );
}
options(
  'engine',
  Object.fromEntries(
    Object.entries(engineNames).map(([k, title]) => [k, title + ' · ' + fmt(data.budget[k].size.bytes) + ' B']),
  ),
  showText,
);
$('sentence').oninput = () => {
  mark($('examples-text'));
  showText();
};
example(
  'examples-text',
  [
    ['日本語', '17匹のカエルと3羽の鳥を、2つの部屋に入れる。'],
    ['ひらがな', '17匹のかえるがいる'],
    ['英語', '17 frogs'],
    ['中国語', '3只青蛙'],
    ['アラビア語', 'وزن: ٣ kg'],
    ['ヒンディー語', 'किताबें × १७'],
    ['ID', 'Order #17'],
    ['規格番号', '802.11g'],
    ['桁区切り', '1 040 km'],
  ],
  s => {
    $('sentence').value = s;
    showText();
  },
);

const labels = {
  main: '追加なし',
  fields: '② 原文',
  full: '③ 全体',
  object: '④ 構造化',
  compact: '短縮文',
  manual: '手作業併用',
  convert: '原文＋換算',
  short: '短縮＋換算',
  flat: '平坦なキー',
  lean: '平坦＋短縮＋換算',
};
const studies = {
  business: '日英12業務 · 36問',
  price: '価格の自由回答 · 8問',
  fresh: '長さの初回試験 · 12問',
  additional: '換算の追加試験 · 新作16問',
  repeat: '換算の再確認 · 既出12問',
  cord: 'ひもの再確認 · 3問',
};
function study() {
  const k = $('series').value;
  const price = k === 'price';
  const scored = Object.entries(data.studies[k]).filter(
    ([key, v]) => labels[key] && v.measured && !(k === 'price' && key === 'manual'),
  );
  const t = table(
    ['方式', price ? '整合チェック' : '完全一致', '入力', '出力', '合計', '時間中央値', 'P95'],
    scored.map(([key, { measured: m }]) => [
      labels[key],
      (price ? m.consistent : m.ok) + ' / ' + m.n,
      fmt(m.input),
      fmt(m.output),
      fmt(m.total),
      fmt(m.medianMs) + ' ms',
      fmt(m.p95Ms) + ' ms',
    ]),
  );
  const details = price
    ? '価格は金額と区分の一致を調べ、矛盾や確認不能の表現を除く事後の機械チェックです。自由回答の意味を完全には判定できません。'
    : '正解はIDの指定順まで含めて比較しました。情報不足時は、指定した不明回答だけを正解としています。';
  children($('study-table'), t, el('p', details + ' 時間とトークン数は照会上限後の最終回答だけを対象にしています。'));
}
options('series', Object.fromEntries(Object.entries(studies).filter(([k]) => data.studies[k])), study);
study();
$('budget-table').append(
  table(
    ['解析器', '非圧縮', 'gzip', '適合率', '再現率', 'P95'],
    Object.entries(data.budget)
      .sort((a, b) => a[1].size.bytes - b[1].size.bytes)
      .map(([k, v]) => [
        engineNames[k],
        fmt(v.size.bytes) + ' B',
        fmt(v.size.gzip) + ' B',
        pct(v.total.precision),
        pct(v.total.recall),
        v.time.toFixed(1) + ' µs',
      ]),
  ),
);
$('budget-table').append(
  el('p', '対象はFLORES-200 dev の450文です。最小の句専用解析器など、文中で抽出がなかった方式もすべて含みます。'),
);
