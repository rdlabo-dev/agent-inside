'use strict';
const { document, window } = globalThis;
function byId(id) {
  return document.getElementById(id);
}
const report = JSON.parse(byId('receipts').textContent);
function element(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== null && text !== undefined) el.textContent = String(text);
  if (cls) el.className = cls;
  return el;
}

function shipping() {
  return byId('units').value === '' ? null : Number(byId('units').value);
}
function demo() {
  const question = byId('question').value;
  const count = byId('bottles').valueAsNumber;
  const valid = byId('bottles').validity.valid;
  const confirmed = byId('confirmed').value === 'yes';
  byId('facts').textContent = valid
    ? '共通の照会結果　stock(A) → ' + count + '本（' + (confirmed ? '確定' : '推定') + '）'
    : '在庫には0〜9,999,999の整数を入力してください。';
  const samples = [
    ['売場', 6],
    ['配送', shipping()],
    ['画面未選択', null],
  ];
  byId('out').replaceChildren(
    ...samples.map(([title, size]) => {
      const text = valid ? globalThis.Workshop.decide(question, count, confirmed, size) : null;
      const container = element('article', null, 'example' + (text ? '' : ' hold'));
      const row = element('div', null, 'row');
      row.append(element('h3', title), element('small', size ? '1ケース ' + size + '本' : 'ケース未設定'));
      const cause = !valid
        ? '本数を確認してください'
        : question.startsWith('B')
          ? '照会対象が違います'
          : question.endsWith('発送して')
            ? '梱包数を尋ねていません'
            : !confirmed
              ? '確定した在庫だけを使います'
              : 'ケースの本数が未設定です';
      container.append(
        row,
        element('div', text ?? '補足なし', 'answer'),
        element('p', text ? '照会結果にこの一文を追加' : cause),
      );
      return container;
    }),
  );
  if (byId('pick').value === 'connect') showCode();
}
function showPurpose() {
  const question = byId('intent').value;
  const input = byId('quantity');
  const confirmed = byId('certainty').value === 'yes';
  const expected = input.validity.valid
    ? globalThis.Workshop.compare(question, input.valueAsNumber, confirmed)
    : [null, null, null];
  const provided = byId('binding').value;
  const notes =
    provided === 'blind'
      ? expected.map(() => expected[2])
      : provided === 'stale'
        ? [expected[1], expected[0], expected[2]]
        : expected;
  const titles = ['棚卸', '全量発送の見積もり', '用途の指定なし'];
  byId('purpose-out').replaceChildren(
    ...notes.map((text, i) => {
      const mismatch = text !== expected[i];
      const card = element('article', null, 'example' + (mismatch ? ' different' : text ? '' : ' hold'));
      const reason = !input.validity.valid
        ? '0〜9,999,999の整数を入力してください'
        : question.endsWith('送って')
          ? '出荷の依頼には使いません'
          : !confirmed
            ? '推定の在庫には使いません'
            : '数え方が決まりません';
      card.append(
        element('h3', titles[i]),
        element('div', text ?? '補足なし', 'answer'),
        element(
          'p',
          mismatch
            ? text
              ? '用途が逆です。期待した補足は「' + expected[i] + '」'
              : '用途が届かず必要な補足を見送りました'
            : text
              ? '照会結果にこの一文を追加'
              : reason,
        ),
      );
      return card;
    }),
  );
}
byId('which').addEventListener('submit', event => event.preventDefault());
byId('which').addEventListener('input', showPurpose);
byId('inspect').addEventListener('click', () => {
  byId('pick').value = 'packing/purpose';
  showCode();
  byId('write').scrollIntoView();
  byId('pick').focus({ preventScroll: true });
});
showPurpose();
function registration(lang) {
  if (lang === 'ts')
    return `import { createAgent } from '@agent-inside/core';
import { packingNote } from './packing.ts';
import { shopRequest } from './shop.ts';

const agent = createAgent({
  model,
  tools: { stock },
  plugins: [packingNote(q => shopRequest(q, 6, ${shipping()}))],
});`;
  return `from agent_inside import Agent
from packing import packing_note
from shop import shop_request

agent = Agent(
    model, tools=[stock],
    plugins=[packing_note(lambda q: shop_request(q, 6, ${shipping() ?? 'None'}))],
)`;
}
const descriptions = {
  connect:
    'model と stock を用意したアプリで、packing フォルダーのファイルと同じ場所から登録します。末尾の2つの値は通常の箱と配送用ケースの本数です。',
  'packing/purpose':
    '業務の関数で数え方を決め、フックで今回の在庫と結びます。全量発送の画面なら boxCount(\'dispatch\') または box_count("dispatch") を登録します。',
  'packing/shop': '店舗で「ケース」をどう解釈するかを変更します。未設定のケースに、箱の本数を使い回しません。',
  'packing/rules': '商品と本数を読み取れる表現を限定し、確定した在庫だけを計算します。',
  'packing/packing': 'アプリの判定関数を受け取り、今回の対象に一致する照会が1件だけあれば補足を返します。',
  'packing/try':
    '同梱のサンプルで Node 24 または Python 3.12 を使います。TypeScript は模擬入力でフックを、Python は計算関数だけを実行します。',
  'preferences/app': '選択された言語と実際の画面が一致し、共有が許されている時だけ画面の辞書を渡します。',
  'preferences/labels': '表示名の補足が必要なときにだけ今回の照会を取得します。',
  'inputs/apps': '先頭の2関数が通販と対面の違いです。ツール側で判断し、入力と出力の定義も変更しています。',
  'finish/answer':
    '基準版では利用不可。試作では、質問と一致する唯一の照会から計算できた場合だけ answer を返せます。再生時は rules と同じ場所に置きます。',
};
let language = 'ts';
function showCode() {
  const key = byId('pick').value;
  byId('explain').textContent = descriptions[key];
  byId('filename').textContent = (key === 'connect' ? 'packing/登録例' : key) + '.' + language;
  byId('snippet').textContent = key === 'connect' ? registration(language) : report.code[key][language];
  byId('snippet').parentElement.scrollTo(0, 0);
  byId('copy').textContent = 'コピー';
  document
    .querySelectorAll('[data-lang]')
    .forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.lang === language)));
}
document.querySelectorAll('[data-lang]').forEach(btn =>
  btn.addEventListener('click', () => {
    language = btn.dataset.lang;
    showCode();
  }),
);
byId('pick').addEventListener('change', showCode);
byId('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(byId('snippet').textContent);
    byId('copy').textContent = 'コピーしました';
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(byId('snippet'));
    selection.removeAllRanges();
    selection.addRange(range);
    byId('copy').textContent = '選択済み・手動でコピー';
  }
});
byId('demo').addEventListener('input', demo);
byId('demo').addEventListener('submit', e => e.preventDefault());
byId('reset').addEventListener('click', () => {
  byId('demo').reset();
  demo();
});
demo();
function table(id, headers, rows) {
  const wrap = element('div', null, 'scroll');
  wrap.tabIndex = 0;
  const t = element('table');
  t.setAttribute('aria-label', byId(id).previousElementSibling.textContent);
  const header = t.createTHead().insertRow();
  headers.forEach(title => header.append(element('th', title)));
  const body = t.createTBody();
  for (const cells of rows) {
    const tr = body.insertRow();
    cells.forEach((value, i) => {
      const highlight = ['誤補足', '見逃し', '不要な補足'].includes(headers[i]) && Number(value) > 0;
      tr.append(element('td', value, highlight ? 'hot' : ''));
    });
  }
  wrap.append(t);
  byId(id).append(wrap);
}
const named = {
  none: '補足なし',
  six: '一律6本',
  bound: '設定ごとに固定',
  scoped: 'ターン別に分離',
  mutable: '可変の設定を共有',
  synonym: 'ケースと箱を同一視',
  local: '店の定義を使う',
  stocktake: '満箱を既定にする',
  dispatch: '全量を既定にする',
  screen: '作業に合わせる',
  blind: '用途の情報なし',
  stale: '棚卸と全量を取り違える',
};
function samples(id, group, strategies) {
  const phase = group === 'purpose' ? 'purpose' : group === 'lexicon' ? 'language' : 'initial';
  const rows = strategies.map(key => {
    const r = report.results.find(x => x.group === group && x.phase === phase && x.strategy === key);
    return [named[key], r.correct, r.wrong, r.missed, r.unwanted, r.quiet];
  });
  table(id, ['方法', '正しい補足', '誤補足', '見逃し', '不要な補足', '正しい見送り'], rows);
}
samples('applied', 'purpose', ['none', 'stocktake', 'dispatch', 'screen', 'blind', 'stale']);
samples('base', 'original', ['none', 'six', 'bound', 'scoped', 'mutable']);
samples('more', 'lexicon', ['bound', 'synonym', 'local']);
samples('timing', 'concurrent', ['mutable', 'bound', 'scoped']);
table(
  'swapped',
  ['画面', '本数', '期待した補足', '用途を取り違えた場合', '相違点'],
  report.byQuestion
    .filter(x => x.effectOfSwap !== 'unchanged')
    .map(x => [
      x.view === 'stocktake' ? '棚卸' : '全量発送',
      JSON.parse(x.items)[0][1],
      x.expected,
      x.stale,
      x.effectOfSwap === 'purpose' ? '用途のみ' : '用途と数',
    ]),
);
const names = { control: '補足なし', fixed: '日本語で固定', plugin: '表示中の言語', ephemeral: '事前に辞書を渡す' };
table(
  'labels',
  ['方法', '正しい補足', '誤補足', '不要な補足', '送信増分（B）', '保存照会数'],
  Object.entries(report.labels).map(([key, x]) => {
    const j = x.judgements;
    const d = x.bytes.ts - report.labels.control.bytes.ts;
    const notes =
      key === 'ephemeral' ? ['対象外', '対象外', '対象外'] : [j.correct ?? 0, j.wrong ?? 0, j.unnecessary ?? 0];
    return [names[key], ...notes, (d > 0 ? '+' : '') + d.toLocaleString('ja-JP'), x.storedReads];
  }),
);
const choices = report.choices;
table(
  'repair',
  ['場所', '画面での処理', 'モデル呼び出し', '在庫照会', '会話の保存'],
  [
    ['shop', '通販'],
    ['counter', '対面'],
    ['original-ignored-hint', '従来の型・注意を無視'],
    ['original-once', '従来の型・1ステップ上限'],
  ].map(([key, name]) => {
    const r = choices[key];
    return [
      name,
      r.visible?.kind === 'ask' ? '本人に確認' : r.visible ? '在庫を表示' : 'モデルが回答',
      r.requests,
      r.inventory.length,
      r.stored ? 'あり' : 'なし',
    ];
  }),
);
const missed = choices['shop-false-answer'];
byId('storage').textContent =
  '反例　アプリが照会から画面に出せた在庫は' +
  missed.visible.stock.count +
  '箱。しかし、会話にはモデルの「' +
  missed.storedText +
  '」が保存されました。表示の正しさと、次のターンが参照する履歴の正しさは別々に検査する必要があります。';
const routes = { ui: '画面で直接照会', note: '照会に補足（現行）', answer: '会話内で直接回答（試作）' };
table(
  'finish',
  ['経路', 'モデル呼び出し', '在庫照会', '保存メッセージ数', '保存照会数', '文面を決める人・処理'],
  report.finishes
    .filter(r => r.id === 'gift')
    .map(r => [
      routes[r.route],
      r.calls,
      r.reads,
      r.messages,
      r.stored,
      { app: 'アプリ', model: 'モデル', plugin: 'プラグイン' }[r.kind],
    ]),
);
const captions = [
  '照会結果を短くする',
  '回答を確定する',
  '入力の誤りに対応する',
  '計画や回答を見直す',
  '検索語を整える',
  '照会を再利用する',
  '繰り返しを検出する',
  '履歴を絞る',
  '希望を記録する',
  'ツールを選定する',
  '模擬サービスを使う',
  'モデルを切り替える',
];
for (const [i, r] of report.decisions.entries()) {
  const item = element('details');
  const title = element('summary', r.id.toUpperCase() + '　' + captions[i]);
  title.append(element('small', r.name));
  item.append(title);
  const list = element('dl');
  for (const [key, label] of [
    ['decision', '自分で決める'],
    ['place', '現行で書く場所'],
    ['evidence', '以前の実測'],
    ['gap', '追加が必要な条件'],
    ['source', '元の比較資料'],
  ]) {
    list.append(element('dt', label), element('dd', key === 'source' ? 'plugin-hooks-study/' + r.source : r[key]));
  }
  item.append(list);
  byId('matrix').append(item);
}
